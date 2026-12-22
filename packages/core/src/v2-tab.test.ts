import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hex } from 'viem'
import { checkTabPayload, confirmTab, resyncTab, tabKey, decodeHeader, encodeHeader, memoryTabStore, payTab, pqKeys, type TabRequirements } from './v2/index.ts'

const agent = pqKeys(`0x${'33'.repeat(32)}`)
const other = pqKeys(`0x${'34'.repeat(32)}`)
const NOW = 1_800_000_000
const req: TabRequirements = {
  scheme: 'agentag-tab', network: 'eip155:84532', amount: '100', asset: 'native', payTo: '0x00000000000000000000000000000000000000b1', resource: '/v2/signal',
  extra: { vault: '0x00000000000000000000000000000000000000a2', chainId: 84532, merchantId: `0x${'55'.repeat(32)}` as Hex, registry: '0x00000000000000000000000000000000000000a1', tabAmount: '250', tabTtl: 3600 },
}
const KEY = tabKey(agent.keyId, req.extra.merchantId)
const check = (p: ReturnType<typeof payTab>, known: { amount: bigint; expiry: number; cumulative: bigint; closeTx?: string } | null, now = NOW, pk = agent.publicKey) =>
  checkTabPayload(p, req.extra, 100n, pk, agent.keyId, known, now)

test('first payment opens a tab and vouches for the price', () => {
  const p = payTab(agent, req, memoryTabStore(), NOW)
  assert.ok(p.open)
  assert.equal(p.voucher.cumulative, '100')
  assert.equal(check(p, null), null)
})

test('second payment reuses the tab and raises the total', () => {
  const store = memoryTabStore()
  const a = payTab(agent, req, store, NOW)
  confirmTab(store, KEY)
  const b = payTab(agent, req, store, NOW + 5)
  assert.equal(b.open, undefined)
  assert.equal(b.voucher.tabId, a.voucher.tabId)
  assert.equal(b.voucher.cumulative, '200')
  assert.equal(check(b, { amount: 250n, expiry: a.open!.expiry, cumulative: 100n }, NOW + 5), null)
})

test('opens a new tab when the old one is exhausted or about to expire', () => {
  const store = memoryTabStore()
  const a = payTab(agent, req, store, NOW)
  payTab(agent, req, store, NOW)
  const c = payTab(agent, req, store, NOW) // 300 > 250
  assert.ok(c.open)
  assert.notEqual(c.voucher.tabId, a.voucher.tabId)
  const d = payTab(agent, req, store, NOW + 3600 - 30)
  assert.ok(d.open)
})

test('merchant rejects a replayed or lower voucher, a voucher above the tab, and another agent', () => {
  const store = memoryTabStore()
  const a = payTab(agent, req, store, NOW)
  const known = { amount: 250n, expiry: a.open!.expiry, cumulative: 100n }
  assert.match(check(a, known) ?? '', /must total 200/)
  const bigger = payTab(agent, { ...req, extra: { ...req.extra, tabAmount: '400' } }, memoryTabStore(), NOW)
  assert.match(check(bigger, null) ?? '', /tab amount differs/)
  const over = { ...a, open: undefined, voucher: { ...a.voucher, cumulative: '300' } }
  assert.match(check(over, { ...known, cumulative: 200n }) ?? '', /above the tab amount/)
  const theirs = payTab(other, req, memoryTabStore(), NOW)
  assert.match(check(theirs, null, NOW, other.publicKey) ?? '', /different agent/)
})

test('merchant rejects a forged signature and an expired tab', () => {
  const p = payTab(agent, req, memoryTabStore(), NOW)
  assert.match(check(p, null, NOW, other.publicKey) ?? '', /bad open-tab signature/)
  assert.match(check(p, { amount: 250n, expiry: NOW - 1, cumulative: 0n }) ?? '', /expired/)
})

test('two agents in one process keep separate tabs at the same merchant', () => {
  const store = memoryTabStore()
  const a = payTab(agent, req, store, NOW)
  const b = payTab(other, req, store, NOW)
  assert.ok(b.open)
  assert.notEqual(a.voucher.tabId, b.voucher.tabId)
  assert.equal(b.voucher.cumulative, '100')
})

test('a voucher on a closed tab is refused', () => {
  const p = payTab(agent, req, memoryTabStore(), NOW)
  assert.match(check(p, { amount: 250n, expiry: NOW + 900, cumulative: 0n, closeTx: '0x1' }) ?? '', /closed/)
})

test('an unconfirmed tab is offered again with its first voucher', () => {
  const store = memoryTabStore()
  const a = payTab(agent, req, store, NOW)
  resyncTab(store, KEY, null)
  const b = payTab(agent, req, store, NOW)
  assert.equal(b.voucher.tabId, a.voucher.tabId)
  assert.equal(b.voucher.cumulative, '100')
  assert.equal(check(b, null), null)
})

test('resync takes a lower total, never one above what the agent signed, and drops closed tabs', () => {
  const store = memoryTabStore()
  payTab(agent, req, store, NOW)
  confirmTab(store, KEY)
  payTab(agent, req, store, NOW)
  resyncTab(store, KEY, { cumulative: '100', closed: false })
  assert.equal(store.get(KEY)?.cumulative, 100n)
  resyncTab(store, KEY, { cumulative: '200', closed: false })
  assert.equal(store.get(KEY), undefined)
  payTab(agent, req, store, NOW)
  resyncTab(store, KEY, { cumulative: '100', closed: true })
  assert.equal(store.get(KEY), undefined)
})

test('payment header round-trips', () => {
  const p = payTab(agent, req, memoryTabStore(), NOW)
  assert.deepEqual(decodeHeader(encodeHeader({ x402Version: 2, payload: p })), { x402Version: 2, payload: p })
})
