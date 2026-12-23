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
// a second chain, with its own contracts
process.env.V2_43113_VERIFIER = '0x00000000000000000000000000000000000000c1'
process.env.V2_43113_REGISTRY = '0x00000000000000000000000000000000000000c2'
process.env.V2_43113_VAULT = '0x00000000000000000000000000000000000000c3'
process.env.MERCHANT1_PQ_SEED = '11'.repeat(32)
process.env.CRON_SECRET = 'cron'
delete process.env.REPORT_TOKEN

const { default: express } = await import('express')
const { v2 } = await import('@agentag/core')
const { payOnceV2 } = await import('agent/v2')
const { v2Routes } = await import('./routes.ts')
const { setForTests } = await import('./state.ts')
const { tabs } = await import('./signal.ts')
const { tabDb } = await import('./tabs-db.ts')
const settleDue = (o: { all?: boolean } = {}) => tabs().settleDue(o)
const getTab = tabDb.get

type Store = ReturnType<typeof v2.memoryTabStore>
const NAME = 'pq.agentag.eth'
let n = 0
let seed = ''
let store: Store
let sent: { fn: string; args: readonly unknown[]; to: string }[] = []
let refuse: string | null = null
let failNext = false
let badChecks: string[] = []
let session: string | null = null // the key in the mandate, when it isn't the agent's own
const vault = new Map<string, { amount: bigint; settled: boolean }>()

const chain = {
  pub: {
    readContract: async ({ functionName, args }: { functionName: string; args: [Hex] }) =>
      functionName === 'tabs' ? (vault.get(args[0]) ?? { amount: 0n, settled: false })
        : functionName === 'isActiveMerchant' ? true
          : { payTo: '0x00000000000000000000000000000000000000b1', hostHash: '0x00' },
  },
  refusal: async (c: { args: [Hex, bigint] }) => refuse ?? (vault.has(v2.tabIdOf(c.args[0], c.args[1])) ? 'TabNonceUsed' : null),
  send: async (calls: { address: string; functionName: string; args: readonly unknown[] }[]) => calls.map((c) => {
    sent.push({ fn: c.functionName, args: c.args, to: c.address })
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
let asked: (number | undefined)[] = []
const verify = async (name: string, _amount: bigint, chainId?: number) => (asked.push(chainId), {
  name, agentId: v2.pqKeys(seed).keyId, ownerId: null, mandate: { sessionKey: session ?? v2.sessionKeyOf(seed).address },
  checks: ['mandate', 'budget', 'owner', 'tier'].map((id) => ({ id, ok: !badChecks.includes(id), label: id })),
})

const AT = (chainId = 84532) => ({ chainId, vault: (chainId === 84532 ? process.env.V2_VAULT : process.env.V2_43113_VAULT) as Hex, merchantId: v2.pqKeys('11'.repeat(32)).keyId })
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
  session = null
  asked = []
})
const pay = (s = store, chainId?: number) => payOnceV2({ name: NAME, pqSeed: seed }, url, { store: s, chainId, client: {} as never })
const count = (fn: string) => sent.filter((s) => s.fn === fn).length
const tabId = () => store.get(v2.tabKey(v2.pqKeys(seed).keyId, AT()))!.tabId

test('ten calls use one tab: one open, one close with the full total, then a new tab', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await pay()).status, 200)
  assert.equal(count('openTab'), 1)
  const close = sent.find((s) => s.fn === 'closeTab')
  assert.equal(close?.args[1], 10_000n)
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
  const key = v2.tabKey(v2.pqKeys(seed).keyId, AT())
  store.set(key, { ...store.get(key)!, cumulative: 3_000n })
  const r = await pay()
  assert.equal(r.status, 200)
  assert.equal((await getTab(tabId()))?.cumulative, 2_000n)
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
  await tabDb.open({ tabId: id, chainId: 84532, vault: AT().vault, sessionKey: '0x', agentId: id, merchantId: id, amount: 5n, expiry: Math.floor(Date.now() / 1000) - 3600, openTx: null })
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
  const s = () => { const c = v2.memoryTabStore(); c.set(v2.tabKey(t.agentId, AT()), { ...store.get(v2.tabKey(t.agentId, AT()))! }); return c }
  const both = await Promise.all([pay(s()), pay(s())])
  assert.ok(both.some((r) => r.status === 200))
  // the loser never gets a free call: every 200 on this tab raised the stored total or opened a tab
  const paid = both.filter((r) => r.status === 200).length
  const after = (await getTab(t.tabId))!
  assert.equal((after.cumulative - t.cumulative) / 1_000n + BigInt(count('openTab') - 1), BigInt(paid))
  assert.equal(await tabDb.voucher(t.tabId, after.cumulative, '0x00'), false)
})

test('no agent is 401, a signature for another path is 403', async () => {
  const post = (body: object) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await post({})).status, 401)
  assert.equal((await post({ agent: v2.signRequest(v2.pqKeys(seed), NAME, 'POST', '/v2/other') })).status, 403)
})

test('one offer lists both chains, each with its own vault, at the same price', async () => {
  const { accepts } = (await (await fetch(url)).json()) as { accepts: { network: string; amount: string; extra: { vault: string } }[] }
  assert.deepEqual(accepts.map((a) => [a.network, a.amount, a.extra.vault]), [
    ['eip155:84532', '1000', process.env.V2_VAULT],
    ['eip155:43113', '1000', process.env.V2_43113_VAULT],
  ])
})

test('paying on Fuji opens and settles on Fuji; the same agent keeps a separate tab on Base', async () => {
  assert.equal((await pay(store, 43113)).status, 200)
  assert.equal((await pay(store)).status, 200)
  assert.deepEqual(asked, [43113, 84532])
  assert.deepEqual(sent.map((s) => s.to), [process.env.V2_43113_VAULT, process.env.V2_VAULT])
  const { settled } = await settleDue({ all: true })
  assert.deepEqual(settled.map((x) => x.chainId).sort(), [43113, 84532])
  assert.deepEqual(sent.slice(2).map((s) => [s.fn, s.to]).sort(), [['closeTab', process.env.V2_VAULT], ['closeTab', process.env.V2_43113_VAULT]].sort())
})

test('a tab cannot be spent on another chain, and an unknown chain is refused', async () => {
  const agent = v2.pqKeys(seed)
  await pay(store, 43113)
  const { accepts } = (await (await fetch(url)).json()) as { accepts: Parameters<typeof v2.payTab>[1][] }
  // the same tab presented as if it were on Base
  const payload = await v2.payTab({ agentId: agent.keyId, session: v2.sessionKeyOf(seed) }, accepts[1], store)
  const post = (network: string) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: v2.signRequest(agent, NAME, 'POST', '/v2/signal'), payment: { x402Version: 2, scheme: v2.TAB_SCHEME, network, payload } }) })
  const r = await post('eip155:84532')
  assert.equal(r.status, 402)
  assert.match(((await r.json()) as { error: string }).error, /another chain/)
  assert.equal((await post('eip155:1')).status, 402)
  assert.equal(sent.length, 1)
})

test('a new session key in the mandate stops the old one, but its open tab can still be used and collected', async () => {
  await pay()
  session = `0x${'77'.repeat(20)}`
  assert.equal((await pay()).status, 200)
  const r = await pay(v2.memoryTabStore())
  assert.equal(r.status, 402)
  assert.match((r.body as { error: string }).error, /bad open-tab signature/)
  assert.equal(count('openTab'), 1)
})

test('an unset secret locks its route', async () => {
  const at = (path: string, token: string) => fetch(new URL(path, url), { method: 'POST', headers: { authorization: `Bearer ${token}` } })
  assert.equal((await at('/v2/report', 'undefined')).status, 401)
  assert.equal((await at('/v2/tabs/close', 'wrong')).status, 401)
  assert.equal((await at('/v2/tabs/close', 'cron')).status, 200)
})
