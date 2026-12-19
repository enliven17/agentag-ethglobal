// /v2/signal: the paid endpoint, x402-shaped. GET answers 402 with the agentag-tab terms. POST carries
// the agent's ML-DSA-87 request signature and the payment in the body: ML-DSA-87 signatures are 4.6 KB
// each, and a key, a request signature, an open-tab and a voucher are more than HTTP headers carry.
// The guard checks the agent (verifyAgentV2 and the request signature), then the voucher; a new tab
// is opened on-chain, and the voucher is stored before the paid answer goes out.
import type { Request, Response } from 'express'
import type { Address, Hex } from 'viem'
import { toJSON, v2 } from '@agentag/core'
import { PRICE, TAB_AMOUNT, TAB_TTL } from 'setup/v2/config'
import { sql, withLock } from '../db.ts'
import { chain, deployment, explorer, merchant, verify } from './state.ts'
import { dueTabs, getTab, recordClose, recordOpen, recordVoucher, type TabRow } from './tabs-db.ts'

export type SignalBody = { agent?: { name?: string; ts?: string; sig?: string; key?: string }; payment?: v2.PaymentHeader }
const lockTab = <T>(tabId: Hex, fn: () => Promise<T>) => (sql ? withLock(`tab:${tabId.toLowerCase()}`, fn) : fn())

export async function requirements(path: string): Promise<v2.TabRequirements> {
  const d = deployment()
  const m = await v2.readMerchant(chain().pub, d.registry, merchant().keyId)
  return {
    scheme: v2.TAB_SCHEME,
    network: `eip155:${d.chainId}`,
    amount: PRICE.toString(),
    asset: 'native',
    payTo: m.payTo as Address,
    resource: path,
    extra: { vault: d.vault, chainId: d.chainId, merchantId: merchant().keyId, registry: d.registry, tabAmount: TAB_AMOUNT.toString(), tabTtl: TAB_TTL },
  }
}

export async function closeTab(t: TabRow) {
  if (!t.voucherSig || t.closeTx) return null
  const [r] = await chain().send([v2.calls.closeTab(deployment(), t.tabId, t.cumulative, t.voucherSig)])
  await recordClose(t.tabId, r.transactionHash)
  return r.transactionHash
}

export async function offer(req: Request, res: Response) {
  res.status(402).type('json').send(toJSON({ x402Version: v2.X402_VERSION, error: 'payment required: POST {agent, payment} to this URL', accepts: [await requirements(req.baseUrl + req.path)] }))
}

export async function signal(req: Request, res: Response) {
  const send = (status: number, body: object) => res.status(status).type('json').send(toJSON(body))
  const b = (req.body ?? {}) as SignalBody
  const h = { name: b.agent?.name, ts: b.agent?.ts, sig: b.agent?.sig, key: b.agent?.key }
  const pre = v2.checkRequest(h, req.method, req.baseUrl + req.path, null)
  if (pre.status === 401) return send(401, { error: pre.error })

  const verdict = await verify(h.name!, PRICE)
  const signed = v2.checkRequest(h, req.method, req.baseUrl + req.path, verdict.agentId)
  if (!signed.ok) return send(signed.status, { error: signed.error, verdict })
  // a voucher on a tab that is already open spends money locked (and charged to the owner's tier)
  // when the tab opened, so only today's tier room and the cap left matter for a new tab
  const openTab = b.payment?.payload?.voucher ? await getTab(b.payment.payload.voucher.tabId) : null
  const covered = (id: string) => !!openTab && !openTab.closeTx && openTab.agentId.toLowerCase() === verdict.agentId?.toLowerCase() && (id === 'tier' || id === 'budget')
  if (!verdict.checks.every((c) => c.ok || c.optional || covered(c.id))) return send(403, { error: 'agent is not allowed to pay this merchant', verdict })

  const terms = await requirements(req.baseUrl + req.path)
  const p = b.payment?.payload
  if (b.payment?.scheme !== v2.TAB_SCHEME || !p?.voucher) return send(402, { x402Version: v2.X402_VERSION, error: 'payment required', accepts: [terms] })
  const publicKey = Buffer.from(h.key!, 'base64')
  const tabId = p.voucher.tabId

  const result = await lockTab(tabId, async () => {
    const known = await getTab(tabId)
    const problem = v2.checkTabPayload(p, terms.extra, PRICE, publicKey, verdict.agentId!, known)
    if (problem) return { status: 402, error: problem }
    let openTx: string | null = null
    if (!known) {
      const call = v2.calls.openTab(deployment(), p.agentId, BigInt(p.open!.tabNonce), terms.extra.merchantId, BigInt(p.open!.amount), p.open!.expiry, p.open!.sig)
      // the vault enforces the mandate, cap, balance and the owner's daily tier limit; ask it first
      const refused = await chain().refusal(call)
      if (refused) return { status: 403, error: `the vault refused to open the tab: ${refused}` }
      const [r] = await chain().send([call])
      openTx = r.transactionHash
      await recordOpen({ tabId, agentId: p.agentId, merchantId: terms.extra.merchantId, amount: BigInt(p.open!.amount), expiry: p.open!.expiry, openTx })
    }
    const cumulative = BigInt(p.voucher.cumulative)
    if (!(await recordVoucher(tabId, cumulative, p.voucher.sig))) return { status: 409, error: 'a newer voucher for this tab is already stored' }
    // a full tab is closed right away, so the merchant is paid on-chain without waiting for the cron
    let closeTx: string | null = null
    const amount = known?.amount ?? BigInt(p.open!.amount)
    if (cumulative === amount) closeTx = await closeTab({ ...(known ?? { tabId, agentId: p.agentId, merchantId: terms.extra.merchantId, amount, expiry: p.open!.expiry, openTx, closeTx: null }), cumulative, voucherSig: p.voucher.sig }).catch((e) => {
      console.error('closing a full tab failed, the cron will retry', e)
      return null
    })
    return { status: 200, openTx, closeTx, cumulative, amount }
  })

  if (result.status !== 200) return send(result.status, { x402Version: v2.X402_VERSION, error: result.error, accepts: [terms] })
  const r = result as { openTx: string | null; closeTx: string | null; cumulative: bigint; amount: bigint }
  const receipt = {
    success: true,
    network: terms.network,
    payer: p.agentId,
    tabId,
    cumulative: r.cumulative.toString(),
    tabAmount: r.amount.toString(),
    transaction: r.openTx ?? `voucher:${tabId}:${r.cumulative}`,
    openTx: r.openTx && explorer(r.openTx),
    closeTx: r.closeTx && explorer(r.closeTx),
  }
  // the cron runs once a day on Vercel Hobby, so each paid call also closes up to two due tabs
  for (const t of (await dueTabs().catch(() => [])).filter((t) => t.tabId !== tabId).slice(0, 2)) await closeTab(t).catch((e) => console.error(`closing ${t.tabId} failed`, e))
  res.setHeader('x-payment-response', v2.encodeHeader(receipt))
  const rate = await fetch('https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate').then((x) => x.json()).catch(() => null)
  const usd = rate?.current_rate ? rate.current_rate.cent_equivalent / rate.current_rate.hbar_equivalent / 100 : null
  send(200, { asset: 'HBAR', usd, at: new Date().toISOString(), paidWith: 'agentag-tab', receipt })
}
