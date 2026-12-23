// The v2 ban lab. One click bonds a rogue owner and gives its agent a funded, vault-enforced mandate.
// It pays through a tab, two approved merchants report the owner on-chain, a two-minute challenge
// window passes with no appeal, the ban is final and the bond is slashed to the reporters. Then the
// agent is refused, a new agent of the same owner can't even be given a mandate, and a brand-new
// owner starts over with a new bond and the lowest trust tier.
import { Router, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import { keccak256, namehash, parseEventLogs, toHex, type Address, type Hex } from 'viem'
import { toJSON, v2, KEYS } from '@agentag/core'
import { payOnceV2 } from 'agent/v2'
import { V2_CONFIG } from 'setup/v2/config'
import { migrate, retry, sql, takeQuota } from '../db.ts'
import { provisionOwner, seal, unseal } from '../provision.ts'
import { BASE, chain, chainFrom, deployment, explorer, merchant, secondMerchant, verify } from './state.ts'

type Run = { ownerSeed: string; ownerId: Hex; ownerName: string; agentSeed: string; agentName: string; banAt?: number; chainId?: number; done: string[] }

const memory = new Map<string, Run>()
const ipOf = (req: Request) => req.ip ?? 'unknown'
const fail = (res: Response, status: number, error: string, extra: object = {}) => res.status(status).json({ error, ...extra })
const checks = (v: v2.VerdictV2) => v.checks.map(({ id, ok, label, detail }) => ({ id, ok, label, detail }))

async function load(id: string): Promise<Run | null> {
  if (!sql) return memory.get(id) ?? null
  await migrate()
  const [row] = (await retry(() => sql!`select state from lab_runs where id = ${id}`)) as { state: { sealed: string } }[]
  return row ? unseal<Run>(row.state.sealed) : null
}
async function save(id: string, ip: string, run: Run) {
  if (!sql) return void memory.set(id, run)
  const state = JSON.stringify({ sealed: seal(run) })
  await retry(() => sql!`insert into lab_runs (id, ip, state) values (${id}, ${ip}, ${state}::jsonb) on conflict (id) do update set state = excluded.state`)
}

export const agentRecords = (agentId: Hex, context: string, chainId?: number, ownerId?: Hex) => ({
  text: {
    [KEYS.pq]: v2.pqKeyRecord(agentId),
    [v2.V2_KEYS.vault]: v2.vaultRecord(deployment(chainId).chainId, deployment(chainId).vault),
    [KEYS.context]: context,
    [KEYS.web]: BASE,
    ...(ownerId ? { [v2.V2_KEYS.ownerV2]: ownerId } : {}),
  },
})

// a new owner: its key registered, bonded; and an agent with a funded mandate for this merchant
export async function bringUp(owner: ReturnType<typeof v2.pqKeys>, agent: ReturnType<typeof v2.pqKeys>, agentName: string, chainId: number, sessionKey: Address) {
  const d = deployment(chainId)
  const c = chain(chainId)
  const { registry, lab: { cap, deposit } } = V2_CONFIG
  const explorer = (hash: string) => v2.txUrl(chainId, hash)
  await c.registerKeys(d, [owner.publicKey, agent.publicKey])
  const [enrolled] = await c.send([v2.calls.enroll(d, owner.keyId, v2.signDigest(owner.secretKey, v2.digests.enroll(d, owner.keyId)), registry.minBond), v2.calls.deposit(d, agent.keyId, deposit)])
  const m = { agentId: agent.keyId, nameNode: namehash(agentName), cap, expiry: BigInt(Math.floor(Date.now() / 1000) + 86400), merchantIds: [merchant().keyId], sessionKey }
  const ownerSig = v2.signDigest(owner.secretKey, v2.digests.issue(d, owner.keyId, 0n, m))
  const bindSig = v2.signDigest(agent.secretKey, v2.digests.bindAgent(d, agent.keyId, owner.keyId))
  const [issued] = await c.send([v2.calls.issue(d, owner.keyId, m, ownerSig, bindSig)])
  return { enrollTx: explorer(enrolled.transactionHash), issueTx: explorer(issued.transactionHash) }
}

// a public RPC can lag behind the names just written; wait until the agent verifies as itself
async function untilVerified(name: string, agentId: Hex, chainId?: number) {
  for (let i = 0; i < 15; i++) {
    const v = await verify(name, 0n, chainId).catch(() => null)
    if (v?.agentId === agentId && v.mandate) return
    await new Promise((r) => setTimeout(r, 3000))
  }
}

async function payAs(run: Run) {
  const r = await payOnceV2({ name: run.agentName, pqSeed: run.agentSeed }, new URL('/v2/signal', BASE), { chainId: deployment(run.chainId).chainId, client: chain(run.chainId).pub })
  const body = r.body as { verdict?: v2.VerdictV2; error?: string }
  const receipt = r.payment as { success?: boolean; openTx?: string; transaction?: string } | null
  return { status: r.status, paid: !!receipt?.success, tx: receipt?.openTx ?? receipt?.transaction ?? null, error: body?.error, checks: body?.verdict ? checks(body.verdict) : null }
}

export const lab = Router()

lab.post('/start', async (req, res) => {
  try {
    const chainId = chainFrom(req.body?.chain)
    if (!chainId) return fail(res, 400, 'this merchant is not on that chain')
    if (sql) {
      // a dropped connection to Neon is retried rather than answered with an error page
      const q = await retry(() => takeQuota('demo_runs', ipOf(req), 120, 15, 7410))
      if (q !== 'ok') return fail(res, 429, q === 'ip' ? 'one v2 lab run every 2 minutes per visitor' : 'the v2 lab budget for this hour is spent, try later')
    }
    const id = `v2${randomBytes(6).toString('hex')}`
    const ownerSeed = randomBytes(32).toString('hex')
    const agentSeed = randomBytes(32).toString('hex')
    const owner = v2.pqKeys(ownerSeed)
    const agent = v2.pqKeys(agentSeed)
    const label = `mallory-${id}`
    const agentName = `bot.${label}.${process.env.ENS_PARENT_LABEL || 'agentag'}.eth`
    const [made, txs] = await Promise.all([
      provisionOwner({ label, ownerId: owner.keyId, agentLabel: 'bot', context: 'v2 lab: a scraper that will be reported', records: agentRecords(agent.keyId, 'v2 lab: a scraper that will be reported', chainId) }),
      bringUp(owner, agent, agentName, chainId, v2.sessionKeyOf(agentSeed).address),
    ])
    const run: Run = { ownerSeed, ownerId: owner.keyId, ownerName: made.ownerName, agentSeed, agentName: made.agentName, chainId, done: ['start'] }
    await save(id, ipOf(req), run)
    res.json({ id, owner: made.ownerName, ownerId: owner.keyId, agent: made.agentName, agentId: agent.keyId, bond: v2.usdc(V2_CONFIG.registry.minBond), chain: v2.networkOf(chainId).name, symbol: v2.SYMBOL, ...txs })
  } catch (err) {
    console.error('v2 lab start failed', err)
    fail(res, 502, `lab setup failed: ${(err as Error).message.slice(0, 200)}`)
  }
})

// each step runs once per run, in order; a step may ask the page to come back later with 425
function step(name: string, after: string, fn: (run: Run) => Promise<object | { retryAfter: number }>) {
  lab.post(`/:id/${name}`, async (req, res) => {
    const id = req.params.id
    if (!/^v2[0-9a-f]{12}$/.test(id)) return fail(res, 400, 'bad lab id')
    try {
      const run = await load(id)
      if (!run) return fail(res, 404, 'no such lab run')
      if (run.done.includes(name)) return fail(res, 409, `${name} already ran`)
      if (!run.done.includes(after)) return fail(res, 409, `run ${after} first`)
      const out = await fn(run)
      if ('retryAfter' in out) {
        await save(id, ipOf(req), run)
        return res.status(425).json(out)
      }
      run.done.push(name)
      await save(id, ipOf(req), run)
      res.type('json').send(toJSON(out))
    } catch (err) {
      console.error(`v2 lab ${name} failed`, err)
      fail(res, 502, `${name} failed: ${(err as Error).message.slice(0, 200)}`)
    }
  })
}

step('pay', 'start', async (run) => (await untilVerified(run.agentName, v2.pqKeys(run.agentSeed).keyId, run.chainId), payAs(run)))

step('report', 'pay', async (run) => {
  const d = deployment(run.chainId)
  const c = chain(run.chainId)
  const reasonHash = keccak256(toHex('v2 lab: scraped data and charged back'))
  const reporters = [merchant(), secondMerchant()]
  const signed = await Promise.all(reporters.map(async (m) => {
    const nonce = await v2.nonceOf(c.pub, d, 'registry', m.keyId)
    return v2.calls.report(d, m.keyId, run.ownerId, reasonHash, v2.signDigest(m.secretKey, v2.digests.report(d, m.keyId, nonce, run.ownerId, reasonHash)))
  }))
  const receipts = await c.send(signed)
  const owner = await v2.readOwner(c.pub, d.registry, run.ownerId)
  run.banAt = owner.banAt
  return { reports: receipts.map((r) => explorer(r.transactionHash, run.chainId)), status: owner.status, banAt: owner.banAt, challengeWindow: Number(V2_CONFIG.registry.challengeWindow) }
})

// the owner had challengeWindow seconds to appeal; after that anyone may make the ban final
step('finalize', 'report', async (run) => {
  const d = deployment(run.chainId)
  const c = chain(run.chainId)
  const block = await c.pub.getBlock()
  const wait = (run.banAt ?? 0) - Number(block.timestamp)
  if (wait > 0) return { retryAfter: wait + 2, banAt: run.banAt }
  const before = await v2.readOwner(c.pub, d.registry, run.ownerId)
  const [r] = await c.send([v2.calls.finalizeBan(d, run.ownerId)])
  const credited = parseEventLogs({ abi: v2.ownerRegistryAbi, logs: r.logs }).filter((l) => l.eventName === 'Credited' || l.eventName === 'Slashed').map((l) => ({ event: l.eventName, ...(l.args as object) }))
  const after = await v2.readOwner(c.pub, d.registry, run.ownerId)
  // both demo merchants are paid to the same address; one claim collects their share of the bond
  const payTo = (await v2.readMerchant(c.pub, d.registry, merchant().keyId)).payTo
  const [claimed] = await c.send([v2.calls.claim(d, payTo)]).catch(() => [null])
  return { tx: explorer(r.transactionHash, run.chainId), status: after.status, slashed: v2.usdc(before.bond), payouts: credited, claimTx: claimed ? explorer(claimed.transactionHash, run.chainId) : null }
})

step('retry', 'finalize', async (run) => payAs(run))

// the same owner, a brand-new agent key: the vault won't even issue it a mandate
step('fresh', 'retry', async (run) => {
  const d = deployment(run.chainId)
  const c = chain(run.chainId)
  const owner = v2.pqKeys(run.ownerSeed)
  const freshSeed = randomBytes(32).toString('hex')
  const fresh = v2.pqKeys(freshSeed)
  await c.registerKeys(d, [fresh.publicKey])
  const m = { agentId: fresh.keyId, nameNode: namehash(`fresh.${run.ownerName}`), cap: V2_CONFIG.lab.cap, expiry: BigInt(Math.floor(Date.now() / 1000) + 86400), merchantIds: [merchant().keyId], sessionKey: v2.sessionKeyOf(freshSeed).address }
  const nonce = await v2.nonceOf(c.pub, d, 'vault', owner.keyId)
  const call = v2.calls.issue(d, owner.keyId, m, v2.signDigest(owner.secretKey, v2.digests.issue(d, owner.keyId, nonce, m)), v2.signDigest(fresh.secretKey, v2.digests.bindAgent(d, fresh.keyId, owner.keyId)))
  return { agentId: fresh.keyId, refused: await c.refusal(call) }
})

// evading the ban means starting over: a new key, a new bond, no history, the lowest daily limit
step('newOwner', 'fresh', async (run) => {
  const d = deployment(run.chainId)
  const c = chain(run.chainId)
  const owner = v2.pqKeys(randomBytes(32).toString('hex'))
  await c.registerKeys(d, [owner.publicKey])
  const [r] = await c.send([v2.calls.enroll(d, owner.keyId, v2.signDigest(owner.secretKey, v2.digests.enroll(d, owner.keyId)), V2_CONFIG.registry.minBond)])
  const view = await v2.readOwner(c.pub, d.registry, owner.keyId)
  return { ownerId: owner.keyId, tx: explorer(r.transactionHash, run.chainId), bond: v2.usdc(view.bond), tier: view.tier, dailyLimit: v2.usdc(view.dailyLimit) }
})

export const labSteps = ['start', 'pay', 'report', 'finalize', 'retry', 'fresh', 'newOwner'] as const
