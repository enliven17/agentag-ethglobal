// Soak run against the live stack: real x402 payments on Hedera, real mandates and ENS names on Sepolia,
// real reports on HCS, and every refusal path the guard has. Throwaway agents are kept in .soak-state.json
// (gitignored, it holds keys) so a rerun reuses them. Needs pnpm merchant. Run: pnpm soak
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AccountCreateTransaction, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk'
import { createPublicClient, createWalletClient, http, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { agentMessage, chain, KEYS, mandateAbi, pqCommit, pqKeys, pqSign, verifyAgent, type Check, type Verdict, trustedReporters } from '@agentag/core'
import { readEnv } from './env.ts'
import { deployRegistry, makeSubname, registerEth, setRecords } from './ens.ts'
import { decodeSoftKey, encodeSoftKey, newSoftKey, signDigest, type SoftKey } from './passkey.ts'

const env = readEnv()
const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const STATE_PATH = fileURLToPath(new URL('../.soak-state.json', import.meta.url))
const MERCHANT = process.env.MERCHANT_URL || env.MERCHANT_URL || 'http://localhost:4021'
const WEB = process.env.WEB_URL || 'https://agentag-eth.vercel.app'
const PRICE = 100_000n
const MANDATE = env.MANDATE_ADDRESS as Address
const PARENT = 'agentag.eth'

type AgentState = { key: Hex; pq: string; hedera?: string }
type State = { agents: Record<string, AgentState>; rogueOwner?: string; rogueRegistry?: string; rogueLabel?: string; tightRun?: number }
const state: State = existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, 'utf8')) : { agents: {} }
const save = () => writeFileSync(STATE_PATH, JSON.stringify(state, null, 2))
// the rogue owner's parent name; a fresh checkout on another machine sets SOAK_ROGUE_LABEL, since .eth names are global
const ROGUE_PARENT_LABEL = (state.rogueLabel = process.env.SOAK_ROGUE_LABEL || state.rogueLabel || 'mallory-agentag')

const relayer = privateKeyToAccount(env.RELAYER_PRIVATE_KEY as Hex)
const transport = http(env.SEPOLIA_RPC_URL || undefined)
const pub = createPublicClient({ chain, transport })
const wallet = createWalletClient({ chain, transport, account: relayer })
const c = { pub, wallet } as never
const hedera = Client.forTestnet().setOperator(env.HEDERA_OPERATOR_ID, PrivateKey.fromStringECDSA(env.HEDERA_OPERATOR_KEY))
const demoOwner = decodeSoftKey(env.DEMO_OWNER_KEY)
const log = (s: string) => console.log(`  ${s}`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// the merchant drops idle keep-alive sockets after 5s; a request that lands on a dropped one is retried once
const fetchRetry = (url: string, init?: RequestInit) => fetch(url, init).catch(() => sleep(300).then(() => fetch(url, init)))

// ---- setup helpers ----

function agent(id: string): AgentState & { address: Address } {
  state.agents[id] ??= { key: generatePrivateKey(), pq: randomBytes(32).toString('hex') }
  save()
  return { ...state.agents[id], address: privateKeyToAccount(state.agents[id].key).address }
}

async function fundHedera(id: string) {
  const a = state.agents[id]
  if (a.hedera) return a.hedera
  const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(PrivateKey.fromStringECDSA(a.key.slice(2))).setInitialBalance(new Hbar(2)).execute(hedera)
  a.hedera = (await tx.getReceipt(hedera)).accountId!.toString()
  save()
  return a.hedera
}

const ownerIdOf = (k: SoftKey) => pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'ownerId', args: [k.qx, k.qy] })
const mandateOf = (a: Address) => pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'mandateOf', args: [a] })

async function send(request: unknown) {
  const hash = await wallet.writeContract(request as never)
  const r = await pub.waitForTransactionReceipt({ hash })
  if (r.status !== 'success') throw new Error(`reverted ${hash}`)
}

// A load-balanced public RPC can answer from a node one block behind, so the digest read right
// after the previous mandate tx may carry a stale nonce and the contract says BadSignature. Read it again.
async function withFreshNonce(fn: () => Promise<void>) {
  for (let i = 0; ; i++) {
    try {
      return await fn()
    } catch (e) {
      if (i >= 4 || !/BadSignature/.test(String((e as Error).message))) throw e
      await sleep(4000)
    }
  }
}

async function issue(owner: SoftKey, a: Address, cap: bigint, scope: string) {
  const id = await ownerIdOf(owner)
  const m = await mandateOf(a)
  if (m.owner === id && m.cap === cap && m.scope === scope) return
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 7 * 86400)
  await withFreshNonce(async () => {
    const digest = await pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'issueDigest', args: [id, a, cap, expiry, scope] })
    const { request } = await pub.simulateContract({ account: relayer, address: MANDATE, abi: mandateAbi, functionName: 'issue', args: [owner.qx, owner.qy, a, cap, expiry, scope, signDigest(owner, digest)] })
    await send(request)
  })
}

async function revoke(owner: SoftKey, a: Address) {
  if ((await mandateOf(a)).revoked) return
  await withFreshNonce(async () => {
    const digest = await pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'revokeDigest', args: [await ownerIdOf(owner), a] })
    const { request } = await pub.simulateContract({ account: relayer, address: MANDATE, abi: mandateAbi, functionName: 'revoke', args: [owner.qx, owner.qy, a, signDigest(owner, digest)] })
    await send(request)
  })
}

// subname under a parent we control, pointing at the agent wallet and its post-quantum key
async function nameAgent(registry: Address, parent: string, label: string, a: AgentState & { address: Address }) {
  await makeSubname(c, registry, label, env.ENS_RESOLVER as Address)
  await setRecords(c, env.ENS_RESOLVER as Address, `${label}.${parent}`, {
    addr: a.address,
    text: { [KEYS.context]: 'Soak test agent', [KEYS.pq]: pqCommit(pqKeys(a.pq).publicKey) },
  })
  return `${label}.${parent}`
}

// ---- probes ----

const verify = (name: string) => verifyAgent({ name, mandateAddress: MANDATE, topicId: env.HCS_TOPIC_ID, host: 'localhost', amount: PRICE, rpcUrl: env.SEPOLIA_RPC_URL || undefined, trusted: trustedReporters(env.TRUSTED_REPORTERS) })

async function waitFor(name: string, test: (v: Verdict) => boolean, ms = 90_000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await verify(name)
    if (test(v) || Date.now() > end) return v
    await sleep(5000)
  }
}

function pay(name: string, a: AgentState) {
  const run = spawnSync('pnpm', ['agent'], {
    cwd: ROOT,
    shell: true,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, AGENT_PRIVATE_KEY: a.key, AGENT_HEDERA_ID: a.hedera ?? '', AGENT_ENS_NAME: name, AGENT_PQ_SEED: a.pq },
  })
  const out = run.stdout + run.stderr
  return { status: Number(out.match(/^(\d{3}) /m)?.[1] ?? 0), settled: /success: true/.test(out), tx: out.match(/transaction: '([^']+)'/)?.[1], out }
}

type Sig = { name: string; a: AgentState; ts?: string; ecdsa?: boolean; pq?: 'own' | 'none' | 'foreign'; pqPath?: string }
async function call({ name, a, ts, ecdsa = true, pq = 'own', pqPath = '/signal' }: Sig) {
  const t = ts ?? Math.floor(Date.now() / 1000).toString()
  const msg = agentMessage(name, 'GET', '/signal', t)
  const acct = privateKeyToAccount(a.key)
  const h: Record<string, string> = { 'x-agent-name': name, 'x-agent-ts': t, 'x-agent-sig': ecdsa ? await acct.signMessage({ message: msg }) : `0x${'11'.repeat(65)}` }
  if (pq !== 'none') {
    const k = pqKeys(pq === 'foreign' ? 'cd'.repeat(32) : a.pq)
    h['x-agent-pq-key'] = Buffer.from(k.publicKey).toString('base64')
    h['x-agent-pq-sig'] = Buffer.from(pqSign(k.secretKey, agentMessage(name, 'GET', pqPath, t))).toString('base64')
  }
  const res = await fetchRetry(`${MERCHANT}/signal`, { headers: h })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, failed: ((body.verdict?.checks ?? []) as Check[]).filter((x) => !x.ok).map((x) => x.id) }
}

async function report(owner: string, agentAddr: Address, name: string, from: 'merchant' | 'second' | 'untrusted') {
  const body = { v: 1, kind: 'report', owner, agent: agentAddr, name, host: from === 'merchant' ? 'localhost' : 'soak.example', reason: 'soak: scraped and refused to pay' }
  if (from === 'merchant') {
    const res = await fetchRetry(`${MERCHANT}/report`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env.REPORT_TOKEN}` }, body: JSON.stringify({ name, reason: body.reason }) })
    if (!res.ok) throw new Error(`report failed ${res.status}`)
    return
  }
  if (from === 'untrusted') {
    // anyone can write to the public topic: here the agent's own account plays a throwaway sybil
    const client = Client.forTestnet().setOperator(env.AGENT_HEDERA_ID, PrivateKey.fromStringECDSA(env.AGENT_PRIVATE_KEY.slice(2)))
    await (await new TopicMessageSubmitTransaction({ topicId: env.HCS_TOPIC_ID, message: JSON.stringify(body) }).execute(client)).getReceipt(client)
    client.close()
    return
  }
  // the second trusted merchant: a distinct Hedera account on the TRUSTED_REPORTERS list
  if (!env.MERCHANT2_HEDERA_ID || !env.MERCHANT2_KEY) throw new Error('No second merchant yet. Run pnpm onchain.')
  const client = Client.forTestnet().setOperator(env.MERCHANT2_HEDERA_ID, PrivateKey.fromStringECDSA(env.MERCHANT2_KEY))
  await (await new TopicMessageSubmitTransaction({ topicId: env.HCS_TOPIC_ID, message: JSON.stringify(body) }).execute(client)).getReceipt(client)
  client.close()
}

// ---- runner ----

const results: { n: number; name: string; ok: boolean; note: string }[] = []
async function scenario(name: string, fn: () => Promise<string | void>) {
  const n = results.length + 1
  try {
    const note = (await fn()) ?? ''
    results.push({ n, name, ok: true, note })
    console.log(`PASS ${n}. ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push({ n, name, ok: false, note: (e as Error).message.slice(0, 200) })
    console.log(`FAIL ${n}. ${name}\n     ${(e as Error).message.slice(0, 400)}`)
  }
}
function expect(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

// ---- setup ----

console.log('\nSetup')
if (!(await fetch(`${MERCHANT}/health`).then((r) => r.ok).catch(() => false))) throw new Error('merchant is not running: pnpm merchant')
const shop = { ...state.agents.shop, key: env.AGENT_PRIVATE_KEY as Hex, pq: env.AGENT_PQ_SEED, hedera: env.AGENT_HEDERA_ID }
const SHOP = env.AGENT_ENS_NAME
const parentRegistry = env.ENS_SUBREGISTRY as Address

const scoped = agent('scoped')
const revoked = agent('revoked')
const rogue = agent('rogue')
state.tightRun = (state.tightRun ?? 0) + 1
const tightId = `tight${state.tightRun}`
agent(tightId)
await fundHedera(tightId)
const tight = agent(tightId) // read back after funding so it carries the Hedera account
log(`agents ready, tight run ${state.tightRun}`)

const SCOPED = await nameAgent(parentRegistry, PARENT, 'scoped', scoped)
await issue(demoOwner, scoped.address, 50n * 100_000_000n, 'market.example')
const TIGHT = await nameAgent(parentRegistry, PARENT, tightId, tight)
await issue(demoOwner, tight.address, 150_000n, 'localhost') // room for one 0.001 HBAR payment, not two
const REVOKED = await nameAgent(parentRegistry, PARENT, 'revoked', revoked)
await issue(demoOwner, revoked.address, 50n * 100_000_000n, 'localhost')
await revoke(demoOwner, revoked.address)
log('scoped, tight and revoked agents named and mandated')

// a second owner with their own parent name, for the owner-mismatch and ban cases
if (!state.rogueOwner) state.rogueOwner = encodeSoftKey(newSoftKey())
save()
const rogueOwner = decodeSoftKey(state.rogueOwner)
const rogueId = await ownerIdOf(rogueOwner)
if (!state.rogueRegistry) state.rogueRegistry = await deployRegistry(c)
save()
await registerEth(c, ROGUE_PARENT_LABEL, state.rogueRegistry as Address, env.ENS_RESOLVER as Address, log)
const ROGUE_PARENT = `${ROGUE_PARENT_LABEL}.eth`
await setRecords(c, env.ENS_RESOLVER as Address, ROGUE_PARENT, { text: { [KEYS.owner]: rogueId } })
agent('spam')
await fundHedera('spam')
const spam = agent('spam')
const SPAM = await nameAgent(state.rogueRegistry as Address, ROGUE_PARENT, 'spam', spam)
await issue(rogueOwner, spam.address, 50n * 100_000_000n, 'localhost')
const spam2 = agent('spam2')
const SPAM2 = await nameAgent(state.rogueRegistry as Address, ROGUE_PARENT, 'spam2', spam2)
await issue(rogueOwner, spam2.address, 50n * 100_000_000n, 'localhost')
// lives under agentag.eth but its mandate comes from the other owner
const ROGUE = await nameAgent(parentRegistry, PARENT, 'rogue', rogue)
await issue(rogueOwner, rogue.address, 50n * 100_000_000n, 'localhost')
log(`second owner ${ROGUE_PARENT} with spam, spam2 and rogue`)

// ---- scenarios ----

console.log('\nScenarios')
const before = (await verify(SHOP)).reputation!.spent

await scenario(`${SHOP} makes 5 hybrid-signed payments in a row`, async () => {
  const txs: string[] = []
  for (let i = 0; i < 5; i++) {
    const p = pay(SHOP, shop)
    expect(p.status === 200 && p.settled, `payment ${i + 1}: ${p.status}\n${p.out.slice(-300)}`)
    txs.push(p.tx ?? '')
  }
  return `last tx ${txs.at(-1)}`
})

await scenario('the owner record counts all 5 on Hedera', async () => {
  const v = await waitFor(SHOP, (x) => x.reputation!.spent >= before + 5n * PRICE)
  expect(v.reputation!.spent >= before + 5n * PRICE, `spent ${v.reputation!.spent}, before ${before}`)
  return `${v.reputation!.receipts} receipts, ${Number(v.reputation!.spent) / 1e8} HBAR spent`
})

const expectRefusal = (status: number, ids: string[]) => async (r: { status: number; failed: string[] }) => {
  expect(r.status === status, `status ${r.status}, wanted ${status}`)
  for (const id of ids) expect(r.failed.includes(id), `check ${id} should fail, failed: ${r.failed.join(',') || 'none'}`)
  return `${status}${ids.length ? `, ${ids.join(', ')} failed` : ''}`
}

await scenario('no identity headers', async () => {
  const s = (await fetchRetry(`${MERCHANT}/signal`)).status
  expect(s === 401, `status ${s}`)
  return '401'
})
await scenario('stale timestamp', async () => expectRefusal(401, [])(await call({ name: SHOP, a: shop, ts: String(Math.floor(Date.now() / 1000) - 3600) })))
await scenario('wrong wallet signature, good ML-DSA', async () => expectRefusal(403, ['key'])(await call({ name: SHOP, a: shop, ecdsa: false })))
await scenario('wallet signature without ML-DSA', async () => expectRefusal(403, ['pq-key'])(await call({ name: SHOP, a: shop, pq: 'none' })))
await scenario('ML-DSA key that ENS does not commit to', async () => expectRefusal(403, ['pq-key'])(await call({ name: SHOP, a: shop, pq: 'foreign' })))
await scenario('ML-DSA signature replayed from another path', async () => expectRefusal(403, ['pq-key'])(await call({ name: SHOP, a: shop, pqPath: '/admin' })))
await scenario('name with no agent behind it', async () => expectRefusal(403, ['name'])(await call({ name: `ghost.${PARENT}`, a: shop })))
await scenario(`${SCOPED} may only pay market.example`, async () => expectRefusal(403, ['scope'])(await call({ name: SCOPED, a: scoped })))
await scenario(`${REVOKED} had its mandate revoked by the passkey`, async () => expectRefusal(403, ['mandate'])(await call({ name: REVOKED, a: revoked })))
await scenario(`${ROGUE} sits under ${PARENT} but another owner signed its mandate`, async () => expectRefusal(403, ['owner'])(await call({ name: ROGUE, a: rogue })))

await scenario(`${TIGHT} pays once inside a 0.0015 HBAR cap`, async () => {
  const p = pay(TIGHT, tight)
  expect(p.status === 200 && p.settled, `${p.status}\n${p.out.slice(-300)}`)
  return p.tx
})
await scenario(`${TIGHT} is refused the second payment, over budget`, async () => {
  await waitFor(TIGHT, (x) => x.reputation!.spent >= PRICE)
  return expectRefusal(403, ['budget'])(await call({ name: TIGHT, a: tight }))
})

const banned = (await verify(SPAM)).reputation?.banned
await scenario(`${SPAM} pays while its owner has no reports`, async () => {
  if (banned) return 'owner already banned by an earlier run, skipped'
  const p = pay(SPAM, spam)
  expect(p.status === 200 && p.settled, `${p.status}\n${p.out.slice(-300)}`)
  return p.tx
})
await scenario('one report alone does not ban the owner', async () => {
  if (banned) return 'owner already banned by an earlier run, skipped'
  await report(rogueId, spam.address, SPAM, 'merchant')
  const v = await waitFor(SPAM, (x) => x.reputation!.reports.length >= 1)
  expect(v.reputation!.reporters === 1 && !v.reputation!.banned, `reporters ${v.reputation!.reporters}, banned ${v.reputation!.banned}`)
  return '1 reporter, still allowed'
})
await scenario('a report from an untrusted account is ignored', async () => {
  if (banned) return 'owner already banned by an earlier run, skipped'
  await report(rogueId, spam.address, SPAM, 'untrusted')
  await sleep(8000) // give the mirror node time to show the message
  const v = await verify(SPAM)
  expect(!v.reputation!.banned && v.reputation!.reporters === 1, `reporters ${v.reputation!.reporters}, banned ${v.reputation!.banned}`)
  return 'still 1 trusted reporter, not banned'
})
await scenario('a second, different trusted merchant bans the owner', async () => {
  if (!banned) await report(rogueId, spam.address, SPAM, 'second')
  const v = await waitFor(SPAM, (x) => !!x.reputation?.banned)
  expect(v.reputation!.banned, `reporters ${v.reputation!.reporters}`)
  return expectRefusal(403, ['record'])(await call({ name: SPAM, a: spam }))
})
await scenario(`${SPAM2}, a fresh wallet of the banned owner, is refused on arrival`, async () => expectRefusal(403, ['record'])(await call({ name: SPAM2, a: spam2 })))

await scenario('live site agrees: banned owner, clean owner, bad input', async () => {
  const get = (q: string) => fetch(`${WEB}/api/verify?${q}`).then(async (r) => ({ status: r.status, body: await r.json() }))
  const bad = await get(`name=${SPAM2}`)
  expect(bad.status === 200 && !bad.body.verdict.allowed, `spam2 ${bad.status} allowed ${bad.body.verdict?.allowed}`)
  const good = await get(`name=${SHOP}`)
  expect(good.status === 200 && good.body.verdict.allowed, `shop ${good.status} allowed ${good.body.verdict?.allowed}`)
  expect((await get('name=not-a-name')).status === 400, 'malformed name not rejected')
  for (const n of [SCOPED, TIGHT, REVOKED, ROGUE, SPAM]) await get(`name=${n}`) // fills the live feed
  return 'banned refused, clean allowed, junk 400'
})

hedera.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} scenarios passed`)
for (const f of failed) console.log(`  FAIL ${f.n}. ${f.name}: ${f.note}`)
process.exit(failed.length ? 1 : 0)
