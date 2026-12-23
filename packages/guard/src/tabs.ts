// Take payment from AI agents, on every chain you are set up on, from agents whose owner is bonded and
// not banned anywhere.
//
//   const gate = tabGuard({ merchantId, relayerKey, price: 1_000n })
//   app.use(express.json())
//   app.use('/signal', gate.middleware)      // GET: 402 with the terms. POST: checked and paid, then next()
//   app.post('/signal', (req, res) => res.json({ paid: res.locals.agentag.receipt }))
//   setInterval(() => gate.settleDue({ all: true }), 3_600_000)
import type { Request, RequestHandler, Response } from 'express'
import type { Address, Hex } from 'viem'
import { toJSON, v2 } from '@agentag/core'

export type TabRow = { tabId: Hex; chainId: number; vault: Address; agentId: Hex; merchantId: Hex; sessionKey: Address; amount: bigint; expiry: number; openTx: string | null; cumulative: bigint; voucherSig: Hex | null; closeTx: string | null }

// Vouchers are your money until the tab is closed on-chain, so use a store that survives a restart.
export type TabDb = {
  get(tabId: Hex): Promise<TabRow | null>
  open(row: Omit<TabRow, 'cumulative' | 'voucherSig' | 'closeTx'>): Promise<void>
  // stores a higher total only; false when the stored one is already as high
  voucher(tabId: Hex, cumulative: bigint, sig: Hex): Promise<boolean>
  close(tabId: Hex, tx: string): Promise<void>
  // tabs of these vaults to settle now; see `isDue`
  due(vaults: Address[], all: boolean): Promise<TabRow[]>
}

// the vault refunds only once the chain's own clock is past the expiry
export const REFUND_MARGIN = 60
// Full tabs, tabs about to expire with something to collect, and expired ones, whose money goes back to
// the agent. With `all`, every tab with something to collect.
export const isDue = (t: TabRow, all: boolean, now = Math.floor(Date.now() / 1000)) =>
  !t.closeTx && (t.expiry + REFUND_MARGIN < now || (!!t.voucherSig && t.expiry > now && (all || t.cumulative === t.amount || t.expiry - now <= 600)))

export function memoryTabDb(): TabDb {
  const rows = new Map<string, TabRow>()
  const key = (id: Hex) => id.toLowerCase()
  return {
    get: async (id) => rows.get(key(id)) ?? null,
    open: async (row) => void (rows.has(key(row.tabId)) || rows.set(key(row.tabId), { ...row, cumulative: 0n, voucherSig: null, closeTx: null })),
    voucher: async (id, cumulative, voucherSig) => {
      const t = rows.get(key(id))
      if (!t || cumulative <= t.cumulative) return false
      rows.set(key(id), { ...t, cumulative, voucherSig })
      return true
    },
    close: async (id, closeTx) => {
      const t = rows.get(key(id))
      if (t) rows.set(key(id), { ...t, closeTx })
    },
    due: async (vaults, all) => [...rows.values()].filter((t) => vaults.some((v) => v.toLowerCase() === t.vault.toLowerCase()) && isDue(t, all)),
  }
}

export type Lock = <T>(name: string, fn: () => Promise<T>) => Promise<T>
export function memoryLock(): Lock {
  const queue = new Map<string, Promise<unknown>>()
  return (name, fn) => {
    const run = (queue.get(name) ?? Promise.resolve()).then(fn, fn)
    const tail = run.catch(() => null)
    queue.set(name, tail)
    void tail.then(() => queue.get(name) === tail && queue.delete(name))
    return run
  }
}

export type GateDeps = {
  merchantId: Hex
  price: bigint
  tabAmount: bigint
  tabTtl: number
  deployments: () => v2.Deployment[] // the first is the default chain
  chain: (chainId: number) => v2.PqChain
  verify: (name: string, amount: bigint, chainId: number) => Promise<v2.VerdictV2>
  db: TabDb
  lock: Lock // one request at a time per tab; shared by every instance that shares `db`
}

export type Receipt = { success: true; network: string; payer: Hex; tabId: Hex; cumulative: string; tabAmount: string; transaction: string; openTx: string | null; closeTx: string | null }
export type PaidLocals = { verdict: v2.VerdictV2; receipt: Receipt }
export type PaidBody = { agent?: { name?: string; ts?: string; sig?: string; key?: string }; payment?: v2.PaymentHeader }

export type TabGate = {
  middleware: RequestHandler
  // Closes or refunds tabs that are due. Call it on a timer, at least once within a tab's lifetime.
  settleDue(opts?: { all?: boolean; max?: number; except?: Hex }): Promise<{ settled: { chainId: number; tx: string }[]; failed: Hex[] }>
  requirements(resource: string, chainId: number): Promise<v2.TabRequirements>
}

export function createTabGate(deps: GateDeps): TabGate {
  const { db, merchantId, price } = deps
  const deployment = (chainId: number) => {
    const d = deps.deployments().find((x) => x.chainId === chainId)
    if (!d) throw new Error(`not set up on chain ${chainId}`)
    return d
  }
  const lockTab = <T>(tabId: Hex, fn: () => Promise<T>) => deps.lock(`tab:${tabId.toLowerCase()}`, fn)
  const chainTab = (tabId: Hex, chainId: number) => deps.chain(chainId).pub.readContract({ address: deployment(chainId).vault, abi: v2.mandateVaultAbi, functionName: 'tabs', args: [tabId] })

  async function requirements(resource: string, chainId: number): Promise<v2.TabRequirements> {
    const d = deployment(chainId)
    const m = await v2.readMerchant(deps.chain(chainId).pub, d.registry, merchantId)
    return {
      scheme: v2.TAB_SCHEME,
      network: `eip155:${chainId}`,
      amount: price.toString(),
      asset: v2.networkOf(chainId).usdc,
      payTo: m.payTo,
      resource,
      extra: { vault: d.vault, chainId, merchantId, registry: d.registry, tabAmount: deps.tabAmount.toString(), tabTtl: deps.tabTtl },
    }
  }

  // Collects the best voucher, or refunds the agent once the tab has expired. Call with the tab's lock held.
  async function settle(tabId: Hex): Promise<{ chainId: number; tx: string } | null> {
    const t = await db.get(tabId)
    if (!t || t.closeTx) return null
    // settled on-chain already, but the answer was lost before it was recorded
    if ((await chainTab(tabId, t.chainId)).settled) {
      await db.close(tabId, 'settled')
      return null
    }
    const now = Math.floor(Date.now() / 1000)
    const expired = t.expiry + REFUND_MARGIN < now
    if (!expired && (!t.voucherSig || t.expiry <= now)) return null
    const d = deployment(t.chainId)
    const [r] = await deps.chain(t.chainId).send([expired ? v2.calls.refundTab(d, tabId) : v2.calls.closeTab(d, tabId, t.cumulative, t.voucherSig!)])
    await db.close(tabId, r.transactionHash)
    return { chainId: t.chainId, tx: r.transactionHash }
  }

  async function settleDue(opts: { all?: boolean; max?: number; except?: Hex } = {}) {
    const settled: { chainId: number; tx: string }[] = []
    const failed: Hex[] = []
    const due = (await db.due(deps.deployments().map((d) => d.vault), !!opts.all)).filter((t) => t.tabId.toLowerCase() !== opts.except?.toLowerCase())
    for (const t of due.slice(0, opts.max ?? 40)) {
      try {
        const done = await lockTab(t.tabId, () => settle(t.tabId))
        if (done) settled.push(done)
      } catch (e) {
        console.error(`settling ${t.tabId} failed`, e)
        failed.push(t.tabId)
      }
    }
    return { settled, failed }
  }

  const answer = (res: Response, status: number, body: object) => void res.status(status).type('json').send(toJSON(body))

  async function offer(resource: string, res: Response) {
    // one option per chain; a chain whose RPC is down is left out rather than failing the whole offer
    const all = await Promise.allSettled(deps.deployments().map((d) => requirements(resource, d.chainId)))
    const accepts = all.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []))
    if (!accepts.length) throw (all[0] as PromiseRejectedResult).reason
    answer(res, 402, { x402Version: v2.X402_VERSION, error: 'payment required: POST {agent, payment} to this URL', accepts })
  }

  // null once it has answered the request itself
  async function take(req: Request, res: Response, resource: string): Promise<PaidLocals | null> {
    const refuse = (status: number, body: object) => (answer(res, status, body), null)
    const b = (req.body ?? {}) as PaidBody
    const h = { name: b.agent?.name, ts: b.agent?.ts, sig: b.agent?.sig, key: b.agent?.key }
    const pre = v2.checkRequest(h, req.method, resource, null)
    if (pre.status === 401) return refuse(401, { error: pre.error })
    const chainId = b.payment?.network ? Number(String(b.payment.network).replace(/^eip155:/, '')) : deps.deployments()[0].chainId
    if (!deps.deployments().some((d) => d.chainId === chainId)) return refuse(402, { x402Version: v2.X402_VERSION, error: `this merchant is not on ${b.payment?.network}` })
    const { vault } = deployment(chainId)

    const verdict = await deps.verify(h.name!, price, chainId)
    const signed = v2.checkRequest(h, req.method, resource, verdict.agentId)
    if (!signed.ok) return refuse(signed.status, { error: signed.error, verdict })
    const p = b.payment?.payload
    // a voucher on a tab that is already open spends money locked (and charged to the owner's tier)
    // when the tab opened, so only today's tier room and the cap left matter for a new tab
    const openTab = p?.voucher ? await db.get(p.voucher.tabId) : null
    const covered = (id: string) => !!openTab && openTab.chainId === chainId && !openTab.closeTx && openTab.agentId.toLowerCase() === verdict.agentId?.toLowerCase() && (id === 'tier' || id === 'budget')
    if (!verdict.checks.every((c) => c.ok || c.optional || covered(c.id))) return refuse(403, { error: 'agent is not allowed to pay this merchant', verdict })

    const terms = await requirements(resource, chainId)
    if (b.payment?.scheme !== v2.TAB_SCHEME || !p?.voucher) return refuse(402, { x402Version: v2.X402_VERSION, error: 'payment required', accepts: [terms] })
    const tabId = p.voucher.tabId

    const result = await lockTab(tabId, async () => {
      let known = await db.get(tabId)
      if (known && known.vault.toLowerCase() !== vault.toLowerCase()) return { status: 402, error: 'that tab is on another chain', tab: null }
      // the vault checks vouchers against the key that opened the tab, so the merchant must too
      const sessionKey = known?.sessionKey ?? verdict.mandate!.sessionKey
      // `tab` in a refusal tells the agent where the merchant stands, so it can correct its own total
      const state = (): v2.TabState => (known ? { cumulative: known.cumulative.toString(), closed: !!known.closeTx || known.expiry <= Date.now() / 1000 } : null)
      const problem = await v2.checkTabPayload(p, terms.extra, price, sessionKey, verdict.agentId!, known)
      if (problem) return { status: 402, error: problem, tab: state() }
      let openTx: string | null = null
      if (!known) {
        const open = p.open!
        const chain = deps.chain(chainId)
        const call = v2.calls.openTab(deployment(chainId), p.agentId, BigInt(open.tabNonce), merchantId, BigInt(open.amount), open.expiry, open.sig)
        // the vault enforces the mandate, cap, balance and the owner's daily tier limit; ask it first
        const refused = await chain.refusal(call)
        if (refused) {
          // it also refuses a tab that is already open: an earlier request opened it and then failed
          const onChain = await chainTab(tabId, chainId)
          if (onChain.amount === 0n || onChain.settled) return { status: 403, error: `the vault refused to open the tab: ${refused}`, tab: { cumulative: '0', closed: true } }
        } else {
          const [r] = await chain.send([call])
          openTx = r.transactionHash
        }
        await db.open({ tabId, chainId, vault, sessionKey, agentId: p.agentId, merchantId, amount: BigInt(open.amount), expiry: open.expiry, openTx })
        known = await db.get(tabId)
      }
      const cumulative = BigInt(p.voucher.cumulative)
      if (!(await db.voucher(tabId, cumulative, p.voucher.sig))) return { status: 409, error: 'a newer voucher for this tab is already stored', tab: state() }
      // a full tab is closed right away, so the merchant is paid on-chain without waiting
      const amount = known!.amount
      const closed = cumulative === amount ? await settle(tabId).catch((e) => {
        console.error('closing a full tab failed, settleDue will retry', e)
        return null
      }) : null
      return { status: 200, openTx, closeTx: closed?.tx ?? null, cumulative, amount }
    })
    if (result.status !== 200) return refuse(result.status, { x402Version: v2.X402_VERSION, error: result.error, tab: result.tab, accepts: [terms] })

    const r = result as { openTx: string | null; closeTx: string | null; cumulative: bigint; amount: bigint }
    const receipt: Receipt = {
      success: true,
      network: terms.network,
      payer: p.agentId,
      tabId,
      cumulative: r.cumulative.toString(),
      tabAmount: r.amount.toString(),
      transaction: r.openTx ?? `voucher:${tabId}:${r.cumulative}`,
      openTx: r.openTx && v2.txUrl(chainId, r.openTx),
      closeTx: r.closeTx && v2.txUrl(chainId, r.closeTx),
    }
    // whoever calls next also settles one other due tab, for hosts where timers don't run
    await settleDue({ max: 1, except: tabId }).catch((e) => console.error('settling due tabs failed', e))
    res.setHeader('x-payment-response', v2.encodeHeader(receipt))
    return { verdict, receipt }
  }

  const middleware: RequestHandler = async (req, res, next) => {
    const resource = req.originalUrl.split('?')[0]
    try {
      if (req.method === 'GET') return await offer(resource, res)
      if (req.method !== 'POST') return void res.status(405).end()
      const paid = await take(req, res, resource)
      if (!paid) return
      res.locals.agentag = paid
    } catch (e) {
      console.error('agentag payment failed', e)
      if (!res.headersSent) res.status(502).json({ error: 'payment could not be processed', detail: (e as Error).message.slice(0, 300) })
      return
    }
    next()
  }
  return { middleware, settleDue, requirements }
}

export type TabGuardOptions = {
  merchantId: Hex // your id in the OwnerRegistry
  relayerKey: Hex // any funded wallet: it pays the gas for opening and closing tabs, and holds no authority
  price: bigint // per call, in USDC's smallest unit: 1_000n is 0.001 USDC
  tabAmount?: bigint // what an agent locks at once; default ten calls
  tabTtl?: number // seconds, up to the vault's one-day limit; default 23 hours
  deployments?: v2.Deployment[] // default: every chain agentag is deployed on
  sepoliaRpcUrl?: string // for ENS names
  rpcUrls?: Record<number, string>
  db?: TabDb
  lock?: Lock
}

export function tabGuard(o: TabGuardOptions): TabGate {
  const deployments = o.deployments ?? v2.DEPLOYMENTS
  if (!deployments.length) throw new Error('no deployments')
  const lock = o.lock ?? memoryLock()
  const chains = new Map<number, v2.PqChain>()
  const chain = (id: number) => {
    if (!chains.has(id)) chains.set(id, v2.createPqChain({ privateKey: o.relayerKey, chainId: id, rpcUrl: o.rpcUrls?.[id], lock: (fn) => lock(`relayer:${id}`, fn) }))
    return chains.get(id)!
  }
  return createTabGate({
    merchantId: o.merchantId,
    price: o.price,
    tabAmount: o.tabAmount ?? o.price * 10n,
    tabTtl: o.tabTtl ?? 82_800,
    deployments: () => deployments,
    chain,
    verify: (name, amount, chainId) => {
      const d = deployments.find((x) => x.chainId === chainId)!
      const elsewhere = deployments.filter((x) => x.chainId !== chainId).map((x) => ({ deployment: x, pub: chain(x.chainId).pub }))
      return v2.verifyAgentV2({ name, ...d, pqChainId: chainId, merchantId: o.merchantId, amount, pq: chain(chainId).pub, sepoliaRpcUrl: o.sepoliaRpcUrl, elsewhere })
    },
    db: o.db ?? memoryTabDb(),
    lock,
  })
}
