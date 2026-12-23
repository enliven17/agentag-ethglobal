import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hex } from 'viem'
import { checkTabPayload, confirmTab, resyncTab, tabKey, decodeHeader, encodeHeader, memoryTabStore, payTab, pqKeys, sessionKeyOf, verifySession, type TabRequirements } from './v2/index.ts'

const who = (seed: string) => ({ agentId: pqKeys(seed).keyId, session: sessionKeyOf(seed) })
const agent = who(`0x${'33'.repeat(32)}`)
const other = who(`0x${'34'.repeat(32)}`)
const NOW = 1_800_000_000
const req: TabRequirements = {
  scheme: 'agentag-tab', network: 'eip155:84532', amount: '100', asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e', payTo: '0x00000000000000000000000000000000000000b1', resource: '/v2/signal',
  extra: { vault: '0x00000000000000000000000000000000000000a2', chainId: 84532, merchantId: `0x${'55'.repeat(32)}` as Hex, registry: '0x00000000000000000000000000000000000000a1', tabAmount: '250', tabTtl: 3600 },
}
const KEY = tabKey(agent.agentId, req.extra)
const check = (p: Awaited<ReturnType<typeof payTab>>, known: { amount: bigint; expiry: number; cumulative: bigint; closeTx?: string } | null, now = NOW, key = agent.session.address) =>
  checkTabPayload(p, req.extra, 100n, key, agent.agentId, known, now)

test('first payment opens a tab and vouches for the price', async () => {
  const p = await payTab(agent, req, memoryTabStore(), NOW)
  assert.ok(p.open)
  assert.equal(p.voucher.cumulative, '100')
  assert.equal(await check(p, null), null)
})

test('second payment reuses the tab and raises the total', async () => {
  const store = memoryTabStore()
  const a = await payTab(agent, req, store, NOW)
  confirmTab(store, KEY)
  const b = await payTab(agent, req, store, NOW + 5)
  assert.equal(b.open, undefined)
  assert.equal(b.voucher.tabId, a.voucher.tabId)
  assert.equal(b.voucher.cumulative, '200')
  assert.equal(await check(b, { amount: 250n, expiry: a.open!.expiry, cumulative: 100n }, NOW + 5), null)
})

test('opens a new tab when the old one is exhausted or about to expire', async () => {
  const store = memoryTabStore()
  const a = await payTab(agent, req, store, NOW)
  await payTab(agent, req, store, NOW)
  const c = await payTab(agent, req, store, NOW) // 300 > 250
  assert.ok(c.open)
  assert.notEqual(c.voucher.tabId, a.voucher.tabId)
  const d = await payTab(agent, req, store, NOW + 3600 - 30)
  assert.ok(d.open)
})

test('merchant rejects a replayed or lower voucher, a voucher above the tab, and another agent', async () => {
  const store = memoryTabStore()
  const a = await payTab(agent, req, store, NOW)
  const known = { amount: 250n, expiry: a.open!.expiry, cumulative: 100n }
  assert.match((await check(a, known)) ?? '', /must total 200/)
  const bigger = await payTab(agent, { ...req, extra: { ...req.extra, tabAmount: '400' } }, memoryTabStore(), NOW)
  assert.match((await check(bigger, null)) ?? '', /tab amount differs/)
  const over = { ...a, open: undefined, voucher: { ...a.voucher, cumulative: '300' } }
  assert.match((await check(over, { ...known, cumulative: 200n })) ?? '', /above the tab amount/)
  const theirs = await payTab(other, req, memoryTabStore(), NOW)
  assert.match((await check(theirs, null, NOW, other.session.address)) ?? '', /different agent/)
})

test('merchant rejects a forged signature and an expired tab', async () => {
  const p = await payTab(agent, req, memoryTabStore(), NOW)
  assert.match((await check(p, null, NOW, other.session.address)) ?? '', /bad open-tab signature/)
  assert.match((await check(p, { amount: 250n, expiry: NOW - 1, cumulative: 0n })) ?? '', /expired/)
})

test('two agents in one process keep separate tabs at the same merchant', async () => {
  const store = memoryTabStore()
  const a = await payTab(agent, req, store, NOW)
  const b = await payTab(other, req, store, NOW)
  assert.ok(b.open)
  assert.notEqual(a.voucher.tabId, b.voucher.tabId)
  assert.equal(b.voucher.cumulative, '100')
})

test('a voucher on a closed tab is refused', async () => {
  const p = await payTab(agent, req, memoryTabStore(), NOW)
  assert.match((await check(p, { amount: 250n, expiry: NOW + 900, cumulative: 0n, closeTx: '0x1' })) ?? '', /closed/)
})

test('an unconfirmed tab is offered again with its first voucher', async () => {
  const store = memoryTabStore()
  const a = await payTab(agent, req, store, NOW)
  resyncTab(store, KEY, null)
  const b = await payTab(agent, req, store, NOW)
  assert.equal(b.voucher.tabId, a.voucher.tabId)
  assert.equal(b.voucher.cumulative, '100')
  assert.equal(await check(b, null), null)
})

test('resync takes a lower total, never one above what the agent signed, and drops closed tabs', async () => {
  const store = memoryTabStore()
  await payTab(agent, req, store, NOW)
  confirmTab(store, KEY)
  await payTab(agent, req, store, NOW)
  resyncTab(store, KEY, { cumulative: '100', closed: false })
  assert.equal(store.get(KEY)?.cumulative, 100n)
  resyncTab(store, KEY, { cumulative: '200', closed: false })
  assert.equal(store.get(KEY), undefined)
  await payTab(agent, req, store, NOW)
  resyncTab(store, KEY, { cumulative: '100', closed: true })
  assert.equal(store.get(KEY), undefined)
})

test('payment header round-trips', async () => {
  const p = await payTab(agent, req, memoryTabStore(), NOW)
  assert.deepEqual(decodeHeader(encodeHeader({ x402Version: 2, payload: p })), { x402Version: 2, payload: p })
})

test('session keys: one per seed and index, unrelated to each other, and only 65-byte low-s signatures count', async () => {
  const seed = `0x${'33'.repeat(32)}`
  assert.equal(sessionKeyOf(seed).address, sessionKeyOf(seed.slice(2)).address)
  assert.notEqual(sessionKeyOf(seed).address, sessionKeyOf(seed, 1).address)
  const digest = `0x${'77'.repeat(32)}` as Hex
  const sig = await agent.session.sign(digest)
  assert.equal(await verifySession(agent.session.address, digest, sig), true)
  assert.equal(await verifySession(other.session.address, digest, sig), false)
  // the mirrored signature recovers to the same key, but the vault refuses it, so the merchant must too
  const n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
  const twin = `0x${sig.slice(2, 66)}${(n - BigInt(`0x${sig.slice(66, 130)}`)).toString(16).padStart(64, '0')}${sig.endsWith('1b') ? '1c' : '1b'}` as Hex
  assert.equal(await verifySession(agent.session.address, digest, twin), false)
  assert.equal(await verifySession(agent.session.address, digest, '0x'), false)
})
