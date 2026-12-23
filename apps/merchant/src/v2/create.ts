// "Create your own agent", v2. The owner's ML-DSA-87 key is derived in the browser from the passkey's
// PRF output and never leaves it: the browser sends its public key and signs the enroll, issue and
// revoke digests itself. The merchant sponsors the testnet bond and deposit, pays the gas, keeps the
// agent's key (sealed) so the agent can pay, and writes the ENS names.
import { Router, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import { hexToBytes, isHex, namehash, type Hex } from 'viem'
import { toJSON, v2 } from '@agentag/core'
import { payOnceV2 } from 'agent/v2'
import { V2_CONFIG } from 'setup/v2/config'
import { migrate, retry, sql, takeQuota } from '../db.ts'
import { labelFree, PARENT, provisionOwner, seal, unseal } from '../provision.ts'
import { agentRecords } from './lab.ts'
import { BASE, chain, chainFrom, deployment, explorer, merchant, verify } from './state.ts'

type Made = { label: string; name: string; ownerId: Hex; ownerKey: Hex; agentSeed: string; cap: string; expiry: string; enrolled?: string; issued?: string; revoked?: string; tab?: string; chainId?: number }

const PUBLIC_KEY_BYTES = 2592 // ML-DSA-87
const memory = new Map<string, Made>()
const ipOf = (req: Request) => req.ip ?? 'unknown'
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error })

let ready: Promise<unknown> | null = null
async function table() {
  await migrate()
  ready ??= sql!`create table if not exists v2_agents (name text primary key, owner text not null, state jsonb not null, ip text not null, at timestamptz not null default now())`
  return ready
}
async function load(name: string): Promise<Made | null> {
  if (!sql) return memory.get(name) ?? null
  await table()
  const [row] = (await retry(() => sql!`select state from v2_agents where name = ${name}`)) as { state: { sealed: string } }[]
  return row ? unseal<Made>(row.state.sealed) : null
}
async function save(made: Made, ip: string) {
  if (!sql) return void memory.set(made.name, made)
  await table()
  const state = JSON.stringify({ sealed: seal(made) })
  await retry(() => sql!`insert into v2_agents (name, owner, state, ip) values (${made.name}, ${made.ownerId}, ${state}::jsonb, ${ip}) on conflict (name) do update set state = excluded.state`)
}
async function limited(req: Request, res: Response, lockId: number, perIp: number, perHour: number) {
  if (!sql) return false
  const q = await retry(() => takeQuota('demo_runs', ipOf(req), perIp, perHour, lockId)).catch(() => null)
  if (q === 'ok') return false
  // no quota, no sponsored bond: each start spends the relayer's USDC
  if (!q) {
    fail(res, 503, 'the rate limiter is unavailable, try again in a minute')
    return true
  }
  fail(res, 429, q === 'ip' ? `one try every ${perIp} seconds per visitor` : 'the budget for this hour is spent, try later')
  return true
}

const mandateOf = (made: Made) => {
  const agent = v2.pqKeys(made.agentSeed)
  return { agentId: agent.keyId, nameNode: namehash(made.name), cap: BigInt(made.cap), expiry: BigInt(made.expiry), merchantIds: [merchant().keyId], sessionKey: v2.sessionKeyOf(made.agentSeed).address }
}
const parseTab = (s: string): v2.OpenTab => {
  const t = JSON.parse(s)
  return { ...t, tabNonce: BigInt(t.tabNonce), amount: BigInt(t.amount), cumulative: BigInt(t.cumulative) }
}
const nameOf = (req: Request) => {
  const name = String(req.body?.name ?? req.query.name ?? '')
  return /^agent\.[a-z0-9-]{3,32}\./.test(name) ? name : null
}

export const create = Router()

// body {label, publicKey}: registers both keys, funds the agent and writes ENS; returns what to sign
create.post('/start', async (req, res) => {
  const label = String(req.body?.label ?? '').toLowerCase()
  const publicKey = String(req.body?.publicKey ?? '')
  if (!/^[a-z0-9-]{3,32}$/.test(label)) return fail(res, 400, 'label: 3 to 32 of a-z, 0-9 and -')
  if (!isHex(publicKey) || hexToBytes(publicKey).length !== PUBLIC_KEY_BYTES) return fail(res, 400, 'publicKey: the ML-DSA-87 public key, hex')
  const chainId = chainFrom(req.body?.chain)
  if (!chainId) return fail(res, 400, 'this merchant is not on that chain')
  if (await limited(req, res, 7411, 120, 15)) return
  try {
    if (!(await labelFree(label))) return fail(res, 409, `${label}.${PARENT} is taken`)
    const d = deployment(chainId)
    const c = chain(chainId)
    const cfg = V2_CONFIG
    const ownerId = v2.keyIdOf(publicKey as Hex)
    const agentSeed = randomBytes(32).toString('hex')
    const agent = v2.pqKeys(agentSeed)
    const name = `agent.${label}.${PARENT}`
    const made: Made = { label, name, ownerId, ownerKey: publicKey as Hex, agentSeed, chainId, cap: cfg.create.cap.toString(), expiry: String(Math.floor(Date.now() / 1000) + 7 * 86400) }
    await Promise.all([
      provisionOwner({ label, ownerId, agentLabel: 'agent', context: 'An agent owned by a passkey-derived ML-DSA-87 key (agentag v2)', records: agentRecords(agent.keyId, 'An agent owned by a passkey-derived ML-DSA-87 key (agentag v2)', chainId) }),
      (async () => {
        await c.registerKeys(d, [hexToBytes(publicKey as Hex), agent.publicKey])
        await c.send([v2.calls.deposit(d, agent.keyId, cfg.create.deposit)])
      })(),
    ])
    await save(made, ipOf(req))
    res.json({ name, ownerId, agentId: agent.keyId, symbol: v2.SYMBOL, decimals: v2.DECIMALS, bond: cfg.registry.minBond.toString(), cap: made.cap, expiry: made.expiry, enrollDigest: v2.digests.enroll(d, ownerId), issueDigest: v2.digests.issue(d, ownerId, 0n, mandateOf(made)) })
  } catch (err) {
    console.error('v2 create start failed', err)
    fail(res, 502, `setup failed: ${(err as Error).message.slice(0, 200)}`)
  }
})

// body {name, enrollSig, issueSig}: both signed in the browser by the owner's ML-DSA-87 key
create.post('/sign', async (req, res) => {
  const name = nameOf(req)
  const { enrollSig, issueSig } = req.body ?? {}
  if (!name || !isHex(enrollSig) || !isHex(issueSig)) return fail(res, 400, 'name, enrollSig and issueSig (hex) required')
  try {
    const made = await load(name)
    if (!made) return fail(res, 404, 'no such agent')
    if (made.issued) return fail(res, 409, 'already signed')
    const d = deployment(made.chainId)
    // a bad signature fails here, before any bond is spent
    if (!v2.verifyDigest(made.ownerKey, v2.digests.enroll(d, made.ownerId), enrollSig)) return fail(res, 403, 'enroll signature does not verify against the owner key')
    if (!v2.verifyDigest(made.ownerKey, v2.digests.issue(d, made.ownerId, 0n, mandateOf(made)), issueSig)) return fail(res, 403, 'mandate signature does not verify against the owner key')
    const c = chain(made.chainId)
    const [enrolled] = await c.send([v2.calls.enroll(d, made.ownerId, enrollSig, V2_CONFIG.registry.minBond)])
    const agent = v2.pqKeys(made.agentSeed)
    const [issued] = await c.send([v2.calls.issue(d, made.ownerId, mandateOf(made), issueSig, v2.signDigest(agent.secretKey, v2.digests.bindAgent(d, agent.keyId, made.ownerId)))])
    made.enrolled = explorer(enrolled.transactionHash, made.chainId)
    made.issued = explorer(issued.transactionHash, made.chainId)
    await save(made, ipOf(req))
    res.json({ enrollTx: made.enrolled, issueTx: made.issued })
  } catch (err) {
    console.error('v2 create sign failed', err)
    fail(res, 502, `sending failed: ${(err as Error).message.slice(0, 200)}`)
  }
})

create.post('/pay', async (req, res) => {
  const name = nameOf(req)
  if (!name) return fail(res, 400, 'name required')
  if (await limited(req, res, 7412, 15, 200)) return
  try {
    const made = await load(name)
    if (!made?.issued) return fail(res, 404, 'no agent with a mandate by that name')
    // the open tab is kept with the agent, so the next call reuses it whichever instance serves it
    const store = v2.memoryTabStore()
    const key = v2.tabKey(v2.pqKeys(made.agentSeed).keyId, { ...deployment(made.chainId), merchantId: merchant().keyId })
    if (made.tab) store.set(key, parseTab(made.tab))
    const r = await payOnceV2({ name, pqSeed: made.agentSeed }, new URL('/v2/signal', BASE), { store, chainId: deployment(made.chainId).chainId, client: chain(made.chainId).pub })
    const body = r.body as { verdict?: v2.VerdictV2; error?: string }
    const tab = store.get(key)
    await save({ ...((await load(name)) ?? made), tab: tab && toJSON(tab) }, ipOf(req))
    res.type('json').send(toJSON({ status: r.status, paid: r.status === 200, receipt: r.payment, error: body?.error, checks: body?.verdict?.checks ?? null }))
  } catch (err) {
    console.error('v2 create pay failed', err)
    fail(res, 502, `payment failed: ${(err as Error).message.slice(0, 200)}`)
  }
})

// what the owner's key must sign to revoke, and the agent's verdict
create.get('/status', async (req, res) => {
  const name = nameOf(req)
  if (!name) return fail(res, 400, 'name required')
  try {
    const made = await load(name)
    if (!made) return fail(res, 404, 'no such agent')
    const d = deployment(made.chainId)
    const nonce = await v2.nonceOf(chain(made.chainId).pub, d, 'vault', made.ownerId)
    const verdict = await verify(name, 0n, made.chainId)
    res.type('json').send(toJSON({ name, ownerId: made.ownerId, revoked: !!made.revoked, revokeDigest: v2.digests.revoke(d, made.ownerId, nonce, mandateOf(made).agentId), verdict }))
  } catch (err) {
    fail(res, 502, (err as Error).message.slice(0, 200))
  }
})

create.post('/revoke', async (req, res) => {
  const name = nameOf(req)
  const { revokeSig } = req.body ?? {}
  if (!name || !isHex(revokeSig)) return fail(res, 400, 'name and revokeSig (hex) required')
  try {
    const made = await load(name)
    if (!made?.issued) return fail(res, 404, 'no agent with a mandate by that name')
    const d = deployment(made.chainId)
    const c = chain(made.chainId)
    const call = v2.calls.revoke(d, made.ownerId, mandateOf(made).agentId, revokeSig)
    const refused = await c.refusal(call)
    if (refused) return fail(res, 403, `the vault refused: ${refused}`)
    const [r] = await c.send([call])
    made.revoked = explorer(r.transactionHash, made.chainId)
    await save(made, ipOf(req))
    res.json({ revokeTx: made.revoked })
  } catch (err) {
    console.error('v2 create revoke failed', err)
    fail(res, 502, `revoke failed: ${(err as Error).message.slice(0, 200)}`)
  }
})
