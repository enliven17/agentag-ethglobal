// The v2 agent: every paid request is signed with ML-DSA-87, and a 402 is answered with a tab
// voucher signed by its session key instead of a fresh on-chain payment. Tabs are remembered per merchant in `store`.
import { createPublicClient, keccak256, toHex, type Hex, type PublicClient } from 'viem'
import { v2 } from '@agentag/core'
import type { PayResult } from '../pay.ts'

export type AgentKeysV2 = { name: string; pqSeed: string }
export type PayV2Options = {
  store?: v2.TabStore
  chainId?: number // which of the merchant's chains to pay on: the one this agent's vault is on
  pqRpcUrl?: string
  client?: PublicClient
  // the merchant's registered host must be the host the agent is calling; skipped for localhost
  checkMerchantHost?: (req: v2.TabRequirements, host: string) => Promise<boolean>
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/
const shared = v2.memoryTabStore()

export async function registryHostMatches(client: PublicClient, req: v2.TabRequirements, host: string) {
  if (LOCAL.test(host)) return true
  const m = await v2.readMerchant(client, req.extra.registry, req.extra.merchantId)
  return m.active && m.hostHash.toLowerCase() === keccak256(toHex(host)).toLowerCase()
}

async function body(res: Response) {
  const text = await res.text()
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

export async function payOnceV2(keys: AgentKeysV2, target: URL, opts: PayV2Options = {}): Promise<PayResult & { tab?: v2.TabPayload }> {
  const pq = v2.pqKeys(keys.pqSeed)
  const first = await fetch(target)
  if (first.status !== 402) return { status: first.status, body: await body(first), payment: null }

  const offer = (await body(first)) as { accepts?: v2.TabRequirements[] }
  const req = offer.accepts?.find((a) => a.scheme === v2.TAB_SCHEME && a.extra.chainId === (opts.chainId ?? v2.DEFAULT_CHAIN))
  if (!req) return { status: 402, body: offer, payment: null }
  const client = opts.client ?? (createPublicClient({ chain: v2.networkOf(req.extra.chainId).chain, transport: v2.readTransport(req.extra.chainId, opts.pqRpcUrl) }) as PublicClient)
  const hostOk = await (opts.checkMerchantHost ?? ((r, h) => registryHostMatches(client, r, h)))(req, target.hostname)
  if (!hostOk) throw new Error(`merchant ${req.extra.merchantId.slice(0, 10)}… is not registered for ${target.hostname}`)

  const store = opts.store ?? shared
  const payer = { agentId: pq.keyId, session: v2.sessionKeyOf(keys.pqSeed) }
  const key = v2.tabKey(pq.keyId, req.extra)
  // one retry: when the merchant's total for the tab differs from ours, take its answer and pay again
  for (let attempt = 0; ; attempt++) {
    const tab = await v2.payTab(payer, req, store)
    const payment: v2.PaymentHeader = { x402Version: v2.X402_VERSION, scheme: v2.TAB_SCHEME, network: req.network, payload: tab }
    // the 4.6 KB ML-DSA-87 signatures ride in the body; headers can't carry them
    const res = await fetch(target, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: v2.signRequest(pq, keys.name, 'POST', target.pathname), payment }) })
    const answer = await body(res)
    if (res.ok) v2.confirmTab(store, key)
    else if (answer && typeof answer === 'object' && 'tab' in answer) {
      v2.resyncTab(store, key, answer.tab as v2.TabState)
      if (attempt === 0 && res.status !== 403) continue
    }
    const receipt = res.headers.get('x-payment-response')
    return { status: res.status, body: answer, payment: receipt ? v2.decodeHeader(receipt) : null, tab }
  }
}

export const agentIdOf = (pqSeed: string): Hex => v2.pqKeys(pqSeed).keyId
