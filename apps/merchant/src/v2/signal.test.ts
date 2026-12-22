// The paid endpoint against a fake vault: real ML-DSA-87 signatures and the real client, no network.
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import type { Hex } from 'viem'

delete process.env.DATABASE_URL
process.env.V2_VERIFIER = '0x00000000000000000000000000000000000000a1'
process.env.V2_REGISTRY = '0x00000000000000000000000000000000000000a2'
process.env.V2_VAULT = '0x00000000000000000000000000000000000000a3'
process.env.MERCHANT1_PQ_SEED = '11'.repeat(32)
process.env.CRON_SECRET = 'cron'
delete process.env.REPORT_TOKEN

const { default: express } = await import('express')
const { v2 } = await import('@agentag/core')
const { payOnceV2 } = await import('agent/v2')
const { v2Routes } = await import('./routes.ts')
const { setForTests } = await import('./state.ts')
const { settleDue } = await import('./signal.ts')
const { getTab, recordOpen, recordVoucher } = await import('./tabs-db.ts')

type Store = ReturnType<typeof v2.memoryTabStore>
const NAME = 'pq.agentag.eth'
let n = 0
let seed = ''
let store: Store
let sent: { fn: string; args: readonly unknown[] }[] = []
let refuse: string | null = null
let failNext = false
let badChecks: string[] = []
const vault = new Map<string, { amount: bigint; settled: boolean }>()

const chain = {
  pub: {
    readContract: async ({ functionName, args }: { functionName: string; args: [Hex] }) =>
      functionName === 'tabs' ? (vault.get(args[0]) ?? { amount: 0n, settled: false })
        : functionName === 'isActiveMerchant' ? true
          : { payTo: '0x00000000000000000000000000000000000000b1', hostHash: '0x00' },
  },
  refusal: async (c: { args: [Hex, bigint] }) => refuse ?? (vault.has(v2.tabIdOf(c.args[0], c.args[1])) ? 'TabNonceUsed' : null),
  send: async (calls: { functionName: string; args: readonly unknown[] }[]) => calls.map((c) => {
    sent.push({ fn: c.functionName, args: c.args })
    if (c.functionName === 'openTab') vault.set(v2.tabIdOf(c.args[0] as Hex, c.args[1] as bigint), { amount: c.args[3] as bigint, settled: false })
    else vault.get(c.args[0] as string)!.settled = true
    // the transaction landed, but the merchant never heard back
    if (failNext) {
      failNext = false
      throw new Error('timed out')
    }
    return { transactionHash: `0x${sent.length}` }
  }),
}
const verify = async (name: string) => ({
  name, agentId: v2.pqKeys(seed).keyId, ownerId: null,
  checks: ['mandate', 'budget', 'owner', 'tier'].map((id) => ({ id, ok: !badChecks.includes(id), label: id })),
})

let server: Server
let url: URL
before(async () => {
  setForTests({ chain: chain as never, verify: verify as never })
  const app = express().use(express.json()).use('/v2', v2Routes)
  await new Promise<void>((r) => { server = app.listen(0, () => r()) })
  url = new URL(`http://localhost:${(server.address() as AddressInfo).port}/v2/signal`)
})
after(() => server.close())
beforeEach(async () => {
  await settleDue({ all: true }) // tabs left open by the test before
  seed = (++n).toString(16).padStart(64, '0')
  store = v2.memoryTabStore()
  sent = []
  refuse = null
  failNext = false
  badChecks = []
})
const pay = (s = store) => payOnceV2({ name: NAME, pqSeed: seed }, url, { store: s, client: {} as never })
const count = (fn: string) => sent.filter((s) => s.fn === fn).length
const tabId = () => store.get(v2.tabKey(v2.pqKeys(seed).keyId, v2.pqKeys('11'.repeat(32)).keyId))!.tabId

test('ten calls use one tab: one open, one close with the full total, then a new tab', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await pay()).status, 200)
  assert.equal(count('openTab'), 1)
  const close = sent.find((s) => s.fn === 'closeTab')
  assert.equal(close?.args[1], 10n ** 12n)
  assert.equal((await pay()).status, 200)
  assert.equal(count('openTab'), 2)
})

test('a request that failed after the tab opened on-chain is recovered, not locked twice', async () => {
  failNext = true
  assert.equal((await pay()).status, 502)
  assert.equal((await pay()).status, 200)
  assert.equal(count('openTab'), 1)
})

test('an agent whose last answer was lost corrects its total and pays', async () => {
  await pay()
  const key = v2.tabKey(v2.pqKeys(seed).keyId, v2.pqKeys('11'.repeat(32)).keyId)
  store.set(key, { ...store.get(key)!, cumulative: 3n * 10n ** 11n })
  const r = await pay()
  assert.equal(r.status, 200)
  assert.equal((await getTab(tabId()))?.cumulative, 2n * 10n ** 11n)
  assert.equal(count('openTab'), 1)
})

test('after the merchant collects a tab, the next call opens a new one instead of riding for free', async () => {
  await pay()
  assert.equal((await settleDue({ all: true })).settled.length, 1)
  assert.equal(count('closeTab'), 1)
  assert.equal((await pay()).status, 200)
  assert.equal(count('openTab'), 2)
  await settleDue({ all: true })
})

test('expired tabs are refunded to the agent, once', async () => {
  const id = `0x${'ee'.repeat(32)}` as Hex
  vault.set(id, { amount: 5n, settled: false })
  await recordOpen({ tabId: id, agentId: id, merchantId: id, amount: 5n, expiry: Math.floor(Date.now() / 1000) - 3600, openTx: null })
  await settleDue()
  await settleDue()
  assert.equal(count('refundTab'), 1)
})

test('a tab settled on-chain but not recorded is not sent again', async () => {
  await pay()
  vault.get(tabId())!.settled = true
  await settleDue({ all: true })
  assert.equal(count('closeTab'), 0)
  assert.equal((await getTab(tabId()))?.closeTx, 'settled')
})

test('the vault refusing a tab is a 403 and nothing is sent', async () => {
  refuse = 'OverTierLimit'
  const r = await pay()
  assert.equal(r.status, 403)
  assert.match((r.body as { error: string }).error, /OverTierLimit/)
  assert.equal(sent.length, 0)
})

test('a used-up daily tier blocks a new tab but not an open one; a revoked mandate blocks both', async () => {
  badChecks = ['tier']
  assert.equal((await pay()).status, 403)
  badChecks = []
  const fresh = (store = v2.memoryTabStore())
  await pay(fresh)
  badChecks = ['tier', 'budget']
  assert.equal((await pay(fresh)).status, 200)
  badChecks = ['mandate']
  assert.equal((await pay(fresh)).status, 403)
})

test('two calls racing with the same voucher: one is paid', async () => {
  await pay()
  const t = (await getTab(tabId()))!
  const s = () => { const c = v2.memoryTabStore(); c.set(v2.tabKey(t.agentId, t.merchantId), { ...store.get(v2.tabKey(t.agentId, t.merchantId))! }); return c }
  const both = await Promise.all([pay(s()), pay(s())])
  assert.ok(both.some((r) => r.status === 200))
  // the loser never gets a free call: every 200 on this tab raised the stored total or opened a tab
  const paid = both.filter((r) => r.status === 200).length
  const after = (await getTab(t.tabId))!
  assert.equal((after.cumulative - t.cumulative) / 10n ** 11n + BigInt(count('openTab') - 1), BigInt(paid))
  assert.equal(await recordVoucher(t.tabId, after.cumulative, '0x00'), false)
})

test('no agent is 401, a signature for another path is 403', async () => {
  const post = (body: object) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await post({})).status, 401)
  assert.equal((await post({ agent: v2.signRequest(v2.pqKeys(seed), NAME, 'POST', '/v2/other') })).status, 403)
})

test('an unset secret locks its route', async () => {
  const at = (path: string, token: string) => fetch(new URL(path, url), { method: 'POST', headers: { authorization: `Bearer ${token}` } })
  assert.equal((await at('/v2/report', 'undefined')).status, 401)
  assert.equal((await at('/v2/tabs/close', 'wrong')).status, 401)
  assert.equal((await at('/v2/tabs/close', 'cron')).status, 200)
})
