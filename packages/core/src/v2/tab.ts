// The "agentag-tab" x402 scheme. A tab is money the agent locks in its vault for one merchant, with
// one on-chain signature (open-tab). Each paid request then carries an off-chain ML-DSA-87 voucher for
// the running total; the merchant closes the tab on-chain with the last voucher and the rest is refunded.
import type { Address, Hex } from 'viem'
import { actionDigest, fieldsFor, tabIdOf } from './digests.ts'
import { signDigest, verifyDigest } from './pq.ts'

export const TAB_SCHEME = 'agentag-tab'
export const X402_VERSION = 2

// what the merchant puts in PaymentRequirements.extra
export type TabExtra = { vault: Address; chainId: number; merchantId: Hex; registry: Address; tabAmount: string; tabTtl: number }
export type TabRequirements = { scheme: typeof TAB_SCHEME; network: string; amount: string; asset: 'native'; payTo: Address; resource: string; extra: TabExtra }

// what the agent sends back
export type TabPayload = {
  agentId: Hex
  open?: { tabNonce: string; amount: string; expiry: number; sig: Hex }
  voucher: { tabId: Hex; cumulative: string; sig: Hex }
}
export type PaymentHeader = { x402Version: number; scheme: typeof TAB_SCHEME; network: string; payload: TabPayload }

export const encodeHeader = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64')
export const decodeHeader = <T>(s: string): T => JSON.parse(Buffer.from(s, 'base64').toString()) as T

export type OpenTab = { tabId: Hex; tabNonce: bigint; amount: bigint; expiry: number; cumulative: bigint }
// keyed by agent and merchant: one process may pay for several agents (the lab, create)
export type TabStore = { get(key: string): OpenTab | undefined; set(key: string, t: OpenTab): void }
export const memoryTabStore = (): TabStore => {
  const m = new Map<string, OpenTab>()
  return { get: (k) => m.get(k.toLowerCase()), set: (k, t) => void m.set(k.toLowerCase(), t) }
}

const randomNonce = () => {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return BigInt(`0x${Buffer.from(b).toString('hex')}`)
}

export const openDigest = (extra: TabExtra, agentId: Hex, tabNonce: bigint, amount: bigint, expiry: number) =>
  actionDigest({ chainId: extra.chainId, target: extra.vault, action: 'open-tab', signer: agentId, nonce: tabNonce, fields: fieldsFor('open-tab', { merchantId: extra.merchantId, amount, expiry: BigInt(expiry) }) })

export const voucherDigest = (extra: TabExtra, agentId: Hex, tabId: Hex, cumulative: bigint) =>
  actionDigest({ chainId: extra.chainId, target: extra.vault, action: 'voucher', signer: agentId, nonce: 0n, fields: fieldsFor('voucher', { tabId, cumulative }) })

// The agent's side: reuse the open tab while it has room and time, otherwise open a new one.
export function payTab(keys: { secretKey: Uint8Array; keyId: Hex }, req: TabRequirements, store: TabStore, now = Math.floor(Date.now() / 1000)): TabPayload {
  const price = BigInt(req.amount)
  const extra = req.extra
  const agentId = keys.keyId
  const key = `${agentId}:${extra.merchantId}`
  let tab = store.get(key)
  let open: TabPayload['open']
  if (!tab || tab.expiry - now <= 60 || tab.cumulative + price > tab.amount) {
    const tabNonce = randomNonce()
    const amount = BigInt(extra.tabAmount)
    if (price > amount) throw new Error('price is larger than a whole tab')
    const expiry = now + extra.tabTtl
    tab = { tabId: tabIdOf(agentId, tabNonce), tabNonce, amount, expiry, cumulative: 0n }
    open = { tabNonce: tabNonce.toString(), amount: amount.toString(), expiry, sig: signDigest(keys.secretKey, openDigest(extra, agentId, tabNonce, amount, expiry)) }
  }
  const cumulative = tab.cumulative + price
  const sig = signDigest(keys.secretKey, voucherDigest(extra, agentId, tab.tabId, cumulative))
  store.set(key, { ...tab, cumulative })
  return { agentId, open, voucher: { tabId: tab.tabId, cumulative: cumulative.toString(), sig } }
}

export type KnownTab = { amount: bigint; expiry: number; cumulative: bigint }

// The merchant's side, before anything is sent on-chain. `known` is the tab as the merchant stored it.
export function checkTabPayload(p: TabPayload, extra: TabExtra, price: bigint, publicKey: Uint8Array, expectedAgentId: Hex, known: KnownTab | null, now = Math.floor(Date.now() / 1000)): string | null {
  if (p.agentId.toLowerCase() !== expectedAgentId.toLowerCase()) return 'payment is from a different agent than the one that signed the request'
  let amount: bigint
  let expiry: number
  let stored = 0n
  if (p.open && !known) {
    const tabNonce = BigInt(p.open.tabNonce)
    amount = BigInt(p.open.amount)
    expiry = p.open.expiry
    if (tabIdOf(p.agentId, tabNonce).toLowerCase() !== p.voucher.tabId.toLowerCase()) return 'tab id does not match its nonce'
    if (amount !== BigInt(extra.tabAmount)) return 'tab amount differs from what the merchant asked'
    if (expiry > now + extra.tabTtl || expiry <= now + 60) return 'tab expiry is out of range'
    if (!verifyDigest(publicKey, openDigest(extra, p.agentId, tabNonce, amount, expiry), p.open.sig)) return 'bad open-tab signature'
  } else if (known) {
    amount = known.amount
    expiry = known.expiry
    stored = known.cumulative
    if (expiry <= now) return 'tab has expired'
  } else {
    return 'unknown tab and no open-tab signature'
  }
  const cumulative = BigInt(p.voucher.cumulative)
  if (cumulative !== stored + price) return `voucher must total ${stored + price}, got ${cumulative}`
  if (cumulative > amount) return 'voucher is above the tab amount'
  if (!verifyDigest(publicKey, voucherDigest(extra, p.agentId, p.voucher.tabId, cumulative), p.voucher.sig)) return 'bad voucher signature'
  return null
}
