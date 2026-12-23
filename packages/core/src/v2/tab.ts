// The "agentag-tab" x402 scheme. A tab is money the agent locks in its vault for one merchant, with
// one on-chain signature (open-tab). Each paid request then carries an off-chain voucher for the running
// total. Both are signed with the session key named in the mandate; the merchant closes the tab on-chain with the last voucher and the rest is refunded.
import type { Address, Hex } from 'viem'
import { actionDigest, fieldsFor, tabIdOf } from './digests.ts'
import { verifySession, type SessionKey } from './session.ts'

export const TAB_SCHEME = 'agentag-tab'
export const X402_VERSION = 2

// what the merchant puts in PaymentRequirements.extra
export type TabExtra = { vault: Address; chainId: number; merchantId: Hex; registry: Address; tabAmount: string; tabTtl: number }
export type TabRequirements = { scheme: typeof TAB_SCHEME; network: string; amount: string; asset: Address; payTo: Address; resource: string; extra: TabExtra }

// what the agent sends back
export type TabPayload = {
  agentId: Hex
  open?: { tabNonce: string; amount: string; expiry: number; sig: Hex }
  voucher: { tabId: Hex; cumulative: string; sig: Hex }
}
export type PaymentHeader = { x402Version: number; scheme: typeof TAB_SCHEME; network: string; payload: TabPayload }

export const encodeHeader = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64')
export const decodeHeader = <T>(s: string): T => JSON.parse(Buffer.from(s, 'base64').toString()) as T

// `cumulative` is the highest total this agent has signed; `open` stays until the merchant confirms the tab
export type OpenTab = { tabId: Hex; tabNonce: bigint; amount: bigint; expiry: number; cumulative: bigint; open?: TabPayload['open'] }
// keyed by agent and merchant: one process may pay for several agents (the lab, create)
export type TabStore = { get(key: string): OpenTab | undefined; set(key: string, t: OpenTab): void; delete(key: string): void }
export const memoryTabStore = (): TabStore => {
  const m = new Map<string, OpenTab>()
  return { get: (k) => m.get(k.toLowerCase()), set: (k, t) => void m.set(k.toLowerCase(), t), delete: (k) => void m.delete(k.toLowerCase()) }
}

// the vault is part of the key: the same agent and merchant may hold a tab on each chain
export const tabKey = (agentId: Hex, at: { chainId: number; vault: Address; merchantId: Hex }) => `${agentId}:${at.chainId}:${at.vault}:${at.merchantId}`

const randomNonce = () => {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return BigInt(`0x${Buffer.from(b).toString('hex')}`)
}

export const openDigest = (extra: TabExtra, agentId: Hex, tabNonce: bigint, amount: bigint, expiry: number) =>
  actionDigest({ chainId: extra.chainId, target: extra.vault, action: 'open-tab', signer: agentId, nonce: tabNonce, fields: fieldsFor('open-tab', { merchantId: extra.merchantId, amount, expiry: BigInt(expiry) }) })

export const voucherDigest = (extra: TabExtra, agentId: Hex, tabId: Hex, cumulative: bigint) =>
  actionDigest({ chainId: extra.chainId, target: extra.vault, action: 'voucher', signer: agentId, nonce: 0n, fields: fieldsFor('voucher', { tabId, cumulative }) })

// The agent's side: reuse the open tab while it has room and time, otherwise open a new one.
export async function payTab(keys: { agentId: Hex; session: SessionKey }, req: TabRequirements, store: TabStore, now = Math.floor(Date.now() / 1000)): Promise<TabPayload> {
  const price = BigInt(req.amount)
  const extra = req.extra
  const agentId = keys.agentId
  const key = tabKey(agentId, extra)
  let tab = store.get(key)
  if (!tab || tab.expiry - now <= 60 || tab.cumulative + price > tab.amount) {
    const tabNonce = randomNonce()
    const amount = BigInt(extra.tabAmount)
    if (price > amount) throw new Error('price is larger than a whole tab')
    const expiry = now + extra.tabTtl
    const open = { tabNonce: tabNonce.toString(), amount: amount.toString(), expiry, sig: await keys.session.sign(openDigest(extra, agentId, tabNonce, amount, expiry)) }
    tab = { tabId: tabIdOf(agentId, tabNonce), tabNonce, amount, expiry, cumulative: 0n, open }
  }
  const cumulative = tab.cumulative + price
  const sig = await keys.session.sign(voucherDigest(extra, agentId, tab.tabId, cumulative))
  store.set(key, { ...tab, cumulative })
  return { agentId, open: tab.open, voucher: { tabId: tab.tabId, cumulative: cumulative.toString(), sig } }
}

// The merchant accepted the voucher, so the tab is open and its open-tab signature is no longer needed
export function confirmTab(store: TabStore, key: string) {
  const tab = store.get(key)
  if (tab) store.set(key, { ...tab, open: undefined })
}

// What the merchant says about a tab when it turns a voucher down; null when it doesn't know the tab
export type TabState = { cumulative: string; closed: boolean } | null

// A lost response or a failed request leaves the two sides with different totals. The agent takes the
// merchant's total only when it is no higher than what the agent itself signed; otherwise, or when the
// tab is closed, it forgets the tab and the next payment opens a new one.
export function resyncTab(store: TabStore, key: string, state: TabState) {
  const tab = store.get(key)
  if (!tab) return
  if (state === null) return tab.open ? store.set(key, { ...tab, cumulative: 0n }) : store.delete(key)
  if (state.closed || BigInt(state.cumulative) > tab.cumulative) return store.delete(key)
  store.set(key, { ...tab, cumulative: BigInt(state.cumulative), open: undefined })
}

// clocks differ by a little; without this an agent a second ahead could never open a full-length tab
const CLOCK_SKEW = 120

export type KnownTab = { amount: bigint; expiry: number; cumulative: bigint; closeTx?: string | null }

// The merchant's side, before anything is sent on-chain. `known` is the tab as the merchant stored it.
// `sessionKey` is the one the tab was opened with, or the mandate's for a new tab.
export async function checkTabPayload(p: TabPayload, extra: TabExtra, price: bigint, sessionKey: Address, expectedAgentId: Hex, known: KnownTab | null, now = Math.floor(Date.now() / 1000)): Promise<string | null> {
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
    if (expiry > now + extra.tabTtl + CLOCK_SKEW || expiry <= now + 60) return 'tab expiry is out of range'
    if (!(await verifySession(sessionKey, openDigest(extra, p.agentId, tabNonce, amount, expiry), p.open.sig))) return 'bad open-tab signature'
  } else if (known) {
    amount = known.amount
    expiry = known.expiry
    stored = known.cumulative
    // a closed tab can't be collected again, so a voucher on it is worth nothing
    if (known.closeTx) return 'tab is closed'
    if (expiry <= now) return 'tab has expired'
  } else {
    return 'unknown tab and no open-tab signature'
  }
  const cumulative = BigInt(p.voucher.cumulative)
  if (cumulative !== stored + price) return `voucher must total ${stored + price}, got ${cumulative}`
  if (cumulative > amount) return 'voucher is above the tab amount'
  if (!(await verifySession(sessionKey, voucherDigest(extra, p.agentId, p.voucher.tabId, cumulative), p.voucher.sig))) return 'bad voucher signature'
  return null
}
