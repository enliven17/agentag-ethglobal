import { Router, type Request, type Response } from 'express'
import { isHex, type Address, type Hex } from 'viem'
import { toJSON, verifyAgent, type Verdict } from '@agentag/core'
import { payOnce } from 'agent/pay'
import { migrate, retry, sql, takeQuota } from './db.ts'
import { fundHedera, issueMandate, labelFree, mandateDigest, newAgentWallet, ownerIdOf, PARENT, provisionOwner, revokeDigest, revokeMandate, seal, unseal, type AgentWallet, type Auth } from './provision.ts'

// "Make your own agent": a visitor's passkey becomes the owner of <label>.agentag.eth and of an
// agent under it. The agent's wallet is held here, encrypted (testnet demo); the leash is the
// visitor's: only their passkey can sign its mandate or revoke it.

const BASE = process.env.MERCHANT_URL ?? 'http://localhost:4021'
const HOST = new URL(BASE).hostname
const CAP = 500_000n // 0.005 HBAR, five paid calls
const AGENT_LABEL = 'agent'
const RESERVED = new Set(['agentag', 'shop', 'www', 'admin', 'root', 'mallory', 'scoped', 'tight', 'revoked', 'rogue', 'spam'])

type Made = { qx: Hex; qy: Hex; ownerId: Hex; ownerName: string; registry: Address; agent: AgentWallet; mandate: { cap: string; expiry: string; scope: string } }

const ipOf = (req: Request) => req.ip ?? 'unknown'
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error })
const b32 = (v: unknown): v is Hex => typeof v === 'string' && isHex(v) && v.length === 66
const uint = (v: unknown) => typeof v === 'string' && /^\d{1,30}$/.test(v)
function parseAuth(a: any): Auth | null {
  if (!a || !b32(a.r) || !b32(a.s) || !uint(a.challengeIndex) || !uint(a.typeIndex) || !isHex(a.authenticatorData) || typeof a.clientDataJSON !== 'string' || a.clientDataJSON.length > 2048) return null
  return { r: a.r, s: a.s, challengeIndex: BigInt(a.challengeIndex), typeIndex: BigInt(a.typeIndex), authenticatorData: a.authenticatorData, clientDataJSON: a.clientDataJSON }
}

async function load(name: string): Promise<Made | null> {
  await migrate()
  const [row] = (await retry(() => sql!`select state from made_agents where name = ${name}`)) as { state: { sealed: string } }[]
  return row ? unseal<Made>(row.state.sealed) : null
}
const save = (name: string, m: Made) => {
  const state = JSON.stringify({ sealed: seal(m) })
  return retry(() => sql!`update made_agents set state = ${state}::jsonb where name = ${name}`)
}

export const create = Router()

create.post('/start', async (req, res) => {
  if (!sql) return fail(res, 503, 'creating agents needs DATABASE_URL')
  const label = typeof req.body?.label === 'string' ? req.body.label.trim().toLowerCase() : ''
  const { qx, qy } = req.body ?? {}
  if (!/^[a-z0-9][a-z0-9-]{2,19}$/.test(label) || label.endsWith('-') || RESERVED.has(label) || label.startsWith('mallory-')) return fail(res, 400, 'pick a name of 3 to 20 letters, digits or dashes')
  if (!b32(qx) || !b32(qy)) return fail(res, 400, 'passkey public key (qx, qy) required')
  try {
    await migrate()
    if (!(await labelFree(label))) return fail(res, 409, `${label}.${PARENT} is taken`)
    const q = await takeQuota('demo_runs', ipOf(req), 300, 20, 7404)
    if (q !== 'ok') return fail(res, 429, q === 'ip' ? 'one new agent every 5 minutes per visitor' : 'enough new agents for this hour, try later')
    const ownerId = (await ownerIdOf(qx, qy)) as Hex
    const agentName = `${AGENT_LABEL}.${label}.${PARENT}`
    // claim the name first, so two visitors cannot race for it
    const claimed = await sql`insert into made_agents (name, owner, label, state, ip) values (${agentName}, ${ownerId}, ${label}, '{}'::jsonb, ${ipOf(req)}) on conflict do nothing returning name`
    if (!claimed.length) return fail(res, 409, `${label}.${PARENT} is taken`)
    const agent = newAgentWallet()
    const [made] = await Promise.all([
      provisionOwner({ label, ownerId, agentLabel: AGENT_LABEL, agent, context: `Buys market data for the owner of ${label}.${PARENT}` }),
      fundHedera(agent, 0.05),
    ])
    const expiry = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400)
    const m: Made = { qx, qy, ownerId, ownerName: made.ownerName, registry: made.registry, agent, mandate: { cap: CAP.toString(), expiry: expiry.toString(), scope: HOST } }
    await save(agentName, m)
    const digest = await mandateDigest(ownerId, agent.address, CAP, expiry, HOST)
    res.json({ name: agentName, ownerName: made.ownerName, ownerId, wallet: agent.address, hedera: agent.hederaId, mandate: m.mandate, digest })
  } catch (err) {
    console.error('create failed', err)
    await sql`delete from made_agents where name = ${`${AGENT_LABEL}.${label}.${PARENT}`} and state = '{}'::jsonb`.catch(() => {})
    fail(res, 502, `could not create the agent: ${(err as Error).message.slice(0, 200)}`)
  }
})

// the digest to sign again, if the passkey prompt was dismissed or the nonce moved
create.post('/digest', async (req, res) => {
  const m = typeof req.body?.name === 'string' ? await load(req.body.name) : null
  if (!m?.agent) return fail(res, 404, 'no such agent')
  const action = req.body.action === 'revoke' ? 'revoke' : 'issue'
  const digest = action === 'revoke' ? await revokeDigest(m.ownerId, m.agent.address) : await mandateDigest(m.ownerId, m.agent.address, BigInt(m.mandate.cap), BigInt(m.mandate.expiry), m.mandate.scope)
  res.json({ action, digest })
})

for (const action of ['mandate', 'revoke'] as const) {
  create.post(`/${action}`, async (req, res) => {
    const name = req.body?.name
    const auth = parseAuth(req.body?.auth)
    if (typeof name !== 'string' || !auth) return fail(res, 400, 'name and passkey signature required')
    try {
      const m = await load(name)
      if (!m?.agent) return fail(res, 404, 'no such agent')
      // the contract checks the passkey signature; a wrong signer reverts in simulation and costs nothing
      const hash =
        action === 'mandate'
          ? await issueMandate(m.qx, m.qy, m.agent.address, BigInt(m.mandate.cap), BigInt(m.mandate.expiry), m.mandate.scope, auth)
          : await revokeMandate(m.qx, m.qy, m.agent.address, auth)
      res.json({ hash })
    } catch (err) {
      fail(res, 422, (err as { shortMessage?: string }).shortMessage ?? `${action} failed`)
    }
  })
}

create.post('/pay', async (req, res) => {
  const name = req.body?.name
  if (typeof name !== 'string') return fail(res, 400, 'name required')
  try {
    const m = await load(name)
    if (!m?.agent?.hederaId) return fail(res, 404, 'no such agent')
    const q = await takeQuota('demo_runs', ipOf(req), 15, 300, 7405)
    if (q !== 'ok') return fail(res, 429, 'one payment every 15 seconds')
    const r = await payOnce({ name, privateKey: m.agent.key, hederaId: m.agent.hederaId, pqSeed: m.agent.pqSeed }, new URL('/signal', BASE))
    const verdict = (r.body as { verdict?: Verdict })?.verdict
    const payment = r.payment as { success?: boolean; transaction?: string } | null
    res.type('json').send(toJSON({ status: r.status, paid: !!payment?.success, tx: payment?.transaction ?? null, data: r.status === 200 ? r.body : undefined, checks: verdict?.checks }))
  } catch (err) {
    console.error('create pay failed', err)
    fail(res, 502, `payment failed: ${(err as Error).message.slice(0, 200)}`)
  }
})

// current verdict for an agent made here, for the page to show progress
create.get('/status', async (req, res) => {
  const name = String(req.query.name ?? '')
  const m = await load(name).catch(() => null)
  if (!m?.agent) return fail(res, 404, 'no such agent')
  const v = await verifyAgent({ name, mandateAddress: process.env.MANDATE_ADDRESS as Address, topicId: process.env.HCS_TOPIC_ID!, host: HOST, amount: 100_000n, rpcUrl: process.env.SEPOLIA_RPC_URL })
  res.type('json').send(toJSON({ name, allowed: v.allowed, checks: v.checks, mandate: v.mandate, reputation: v.reputation && { receipts: v.reputation.receipts, spent: v.reputation.spent, banned: v.reputation.banned } }))
})
