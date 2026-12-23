// /v2/signal: the paid endpoint, x402-shaped. GET answers 402 with the agentag-tab terms. POST carries
// the agent's ML-DSA-87 request signature and the payment in the body: ML-DSA-87 signatures are 4.6 KB
// each, and a key, a request signature, an open-tab and a voucher are more than HTTP headers carry.
// The guard checks the agent (verifyAgentV2 and the request signature), then the voucher; a new tab
// is opened on-chain, and the voucher is stored before the paid answer goes out.
import type { Request, Response } from 'express'
import type { Hex } from 'viem'
import { toJSON, v2 } from '@agentag/core'
import { TAB_TTL, V2_CONFIG as cfg } from 'setup/v2/config'
import { sql, withLock } from '../db.ts'
import { chain, chainFrom, chainIds, deployment, explorer, merchant, verify } from './state.ts'
import { dueTabs, getTab, recordClose, recordOpen, recordVoucher, REFUND_MARGIN } from './tabs-db.ts'

export type SignalBody = { agent?: { name?: string; ts?: string; sig?: string; key?: string }; payment?: v2.PaymentHeader }
// One request at a time per tab. The lease outlasts an on-chain open or close.
const local = new Map<string, Promise<unknown>>()
function lockTab<T>(tabId: Hex, fn: () => Promise<T>): Promise<T> {
  const key = `tab:${tabId.toLowerCase()}`
  if (sql) return withLock(key, fn, 200_000)
  const run = (local.get(key) ?? Promise.resolve()).then(fn, fn)
  local.set(key, run.catch(() => null))
  return run
}

const chainTab = (tabId: Hex, chainId: number) => chain(chainId).pub.readContract({ address: deployment(chainId).vault, abi: v2.mandateVaultAbi, functionName: 'tabs', args: [tabId] })

export async function requirements(path: string, chainId: number): Promise<v2.TabRequirements> {
  const d = deployment(chainId)
  const m = await v2.readMerchant(chain(chainId).pub, d.registry, merchant().keyId)
  return {
    scheme: v2.TAB_SCHEME,
    network: `eip155:${d.chainId}`,
    amount: cfg.price.toString(),
    asset: v2.networkOf(chainId).usdc,
    payTo: m.payTo,
    resource: path,
    extra: { vault: d.vault, chainId: d.chainId, merchantId: merchant().keyId, registry: d.registry, tabAmount: cfg.tabAmount.toString(), tabTtl: TAB_TTL },
  }
}

// Collects the best voucher, or refunds the agent once the tab has expired. Call with the tab's lock held.
async function settle(tabId: Hex): Promise<string | null> {
  const t = await getTab(tabId)
  if (!t || t.closeTx) return null
  // settled on-chain already, but the answer was lost before it was recorded
  if ((await chainTab(tabId, t.chainId)).settled) {
    await recordClose(tabId, 'settled')
    return null
  }
  const now = Math.floor(Date.now() / 1000)
  const expired = t.expiry + REFUND_MARGIN < now
  if (!expired && (!t.voucherSig || t.expiry <= now)) return null
  const d = deployment(t.chainId)
  const [r] = await chain(t.chainId).send([expired ? v2.calls.refundTab(d, tabId) : v2.calls.closeTab(d, tabId, t.cumulative, t.voucherSig!)])
  await recordClose(tabId, r.transactionHash)
  return r.transactionHash
}

export async function settleDue(opts: { all?: boolean; max?: number; except?: Hex } = {}) {
  const settled: { chainId: number; tx: string }[] = []
  const failed: Hex[] = []
  for (const t of (await dueTabs({ all: opts.all, vaults: chainIds().map((id) => deployment(id).vault) })).filter((t) => t.tabId.toLowerCase() !== opts.except?.toLowerCase()).slice(0, opts.max ?? 40)) {
    try {
      const tx = await lockTab(t.tabId, () => settle(t.tabId))
      if (tx) settled.push({ chainId: t.chainId, tx })
    } catch (e) {
      console.error(`settling ${t.tabId} failed`, e)
      failed.push(t.tabId)
    }
  }
  return { settled, failed }
}

export async function offer(req: Request, res: Response) {
  // one option per chain; a chain whose RPC is down is left out rather than failing the whole offer
  const all = await Promise.allSettled(chainIds().map((id) => requirements(req.baseUrl + req.path, id)))
  const accepts = all.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []))
  if (!accepts.length) throw (all[0] as PromiseRejectedResult).reason
  res.status(402).type('json').send(toJSON({ x402Version: v2.X402_VERSION, error: 'payment required: POST {agent, payment} to this URL', accepts }))
}

export async function signal(req: Request, res: Response) {
  const send = (status: number, body: object) => res.status(status).type('json').send(toJSON(body))
  const b = (req.body ?? {}) as SignalBody
  const h = { name: b.agent?.name, ts: b.agent?.ts, sig: b.agent?.sig, key: b.agent?.key }
  const pre = v2.checkRequest(h, req.method, req.baseUrl + req.path, null)
  if (pre.status === 401) return send(401, { error: pre.error })

  const chainId = chainFrom(b.payment?.network)
  if (!chainId) return send(402, { x402Version: v2.X402_VERSION, error: `this merchant is not on ${b.payment?.network}` })

  const verdict = await verify(h.name!, cfg.price, chainId)
  const signed = v2.checkRequest(h, req.method, req.baseUrl + req.path, verdict.agentId)
  if (!signed.ok) return send(signed.status, { error: signed.error, verdict })
  // a voucher on a tab that is already open spends money locked (and charged to the owner's tier)
  // when the tab opened, so only today's tier room and the cap left matter for a new tab
  const openTab = b.payment?.payload?.voucher ? await getTab(b.payment.payload.voucher.tabId) : null
  const covered = (id: string) => !!openTab && openTab.chainId === chainId && !openTab.closeTx && openTab.agentId.toLowerCase() === verdict.agentId?.toLowerCase() && (id === 'tier' || id === 'budget')
  if (!verdict.checks.every((c) => c.ok || c.optional || covered(c.id))) return send(403, { error: 'agent is not allowed to pay this merchant', verdict })

  const terms = await requirements(req.baseUrl + req.path, chainId)
  const p = b.payment?.payload
  if (b.payment?.scheme !== v2.TAB_SCHEME || !p?.voucher) return send(402, { x402Version: v2.X402_VERSION, error: 'payment required', accepts: [terms] })
  const tabId = p.voucher.tabId

  const result = await lockTab(tabId, async () => {
    let known = await getTab(tabId)
    if (known && known.vault.toLowerCase() !== deployment(chainId).vault.toLowerCase()) return { status: 402, error: 'that tab is on another chain', tab: null }
    // the vault checks vouchers against the key that opened the tab, so the merchant must too
    const sessionKey = known?.sessionKey ?? verdict.mandate!.sessionKey
    // `tab` in a refusal tells the agent where the merchant stands, so it can correct its own total
    const state = (): v2.TabState => (known ? { cumulative: known.cumulative.toString(), closed: !!known.closeTx || known.expiry <= Date.now() / 1000 } : null)
    const problem = await v2.checkTabPayload(p, terms.extra, cfg.price, sessionKey, verdict.agentId!, known)
    if (problem) return { status: 402, error: problem, tab: state() }
    let openTx: string | null = null
    if (!known) {
      const open = p.open!
      const call = v2.calls.openTab(deployment(chainId), p.agentId, BigInt(open.tabNonce), terms.extra.merchantId, BigInt(open.amount), open.expiry, open.sig)
      // the vault enforces the mandate, cap, balance and the owner's daily tier limit; ask it first
      const refused = await chain(chainId).refusal(call)
      if (refused) {
        // it also refuses a tab that is already open: an earlier request opened it and then failed
        const onChain = await chainTab(tabId, chainId)
        if (onChain.amount === 0n || onChain.settled) return { status: 403, error: `the vault refused to open the tab: ${refused}`, tab: { cumulative: '0', closed: true } }
      } else {
        const [r] = await chain(chainId).send([call])
        openTx = r.transactionHash
      }
      await recordOpen({ tabId, chainId, vault: deployment(chainId).vault, sessionKey, agentId: p.agentId, merchantId: terms.extra.merchantId, amount: BigInt(open.amount), expiry: open.expiry, openTx })
      known = await getTab(tabId)
    }
    const cumulative = BigInt(p.voucher.cumulative)
    if (!(await recordVoucher(tabId, cumulative, p.voucher.sig))) return { status: 409, error: 'a newer voucher for this tab is already stored', tab: state() }
    // a full tab is closed right away, so the merchant is paid on-chain without waiting for the cron
    const amount = known!.amount
    const closeTx = cumulative === amount ? await settle(tabId).catch((e) => {
      console.error('closing a full tab failed, a later call or the cron will retry', e)
      return null
    }) : null
    return { status: 200, openTx, closeTx, cumulative, amount }
  })

  if (result.status !== 200) return send(result.status, { x402Version: v2.X402_VERSION, error: result.error, tab: result.tab, accepts: [terms] })
  const r = result as { openTx: string | null; closeTx: string | null; cumulative: bigint; amount: bigint }
  const receipt = {
    success: true,
    network: terms.network,
    payer: p.agentId,
    tabId,
    cumulative: r.cumulative.toString(),
    tabAmount: r.amount.toString(),
    transaction: r.openTx ?? `voucher:${tabId}:${r.cumulative}`,
    openTx: r.openTx && explorer(r.openTx, chainId),
    closeTx: r.closeTx && explorer(r.closeTx, chainId),
  }
  // the cron runs once a day on Vercel Hobby, so each paid call also settles one other due tab
  await settleDue({ max: 1, except: tabId }).catch((e) => console.error('settling due tabs failed', e))
  res.setHeader('x-payment-response', v2.encodeHeader(receipt))
  const rate = await fetch('https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate', { signal: AbortSignal.timeout(5000) }).then((x) => x.json()).catch(() => null)
  const usd = rate?.current_rate ? rate.current_rate.cent_equivalent / rate.current_rate.hbar_equivalent / 100 : null
  send(200, { asset: 'HBAR', usd, at: new Date().toISOString(), paidWith: 'agentag-tab', receipt })
}
