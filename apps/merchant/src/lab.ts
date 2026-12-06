import { Router, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import type { Address, Hex } from 'viem'
import { toJSON, verifyAgent, type Verdict } from '@agentag/core'
import { newSoftKey, signDigest, type SoftKey } from 'setup/passkey'
import { payOnce } from 'agent/pay'
import { migrate, retry, sql, takeQuota } from './db.ts'
import { fundHedera, issueCall, mandateDigest, newAgentWallet, ownerIdOf, provisionAgent, provisionOwner, report, seal, unseal, type AgentWallet } from './provision.ts'

// The ban lab: one click makes a rogue owner with a live agent. It pays, two trusted merchants
// report it on HCS, it is refused, and a brand-new wallet of the same owner is refused on arrival.

const BASE = process.env.MERCHANT_URL ?? 'http://localhost:4021'
const HOST = new URL(BASE).hostname
const CAP = 1_000_000n // 0.01 HBAR
const PRICE = 100_000n

type Run = { owner: SoftKey; ownerId: Hex; ownerName: string; registry: Address; agents: Record<string, AgentWallet & { name: string }>; done: string[] }

const ipOf = (req: Request) => req.ip ?? 'unknown'
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error })
const checks = (v: Verdict) => v.checks.map(({ id, ok, label, optional }) => ({ id, ok, label, optional }))
const verify = (name: string) =>
  verifyAgent({ name, mandateAddress: process.env.MANDATE_ADDRESS as Address, topicId: process.env.HCS_TOPIC_ID!, host: HOST, amount: PRICE, rpcUrl: process.env.SEPOLIA_RPC_URL })

async function load(id: string): Promise<Run | null> {
  await migrate()
  const [row] = (await retry(() => sql!`select state from lab_runs where id = ${id}`)) as { state: { sealed: string } }[]
  return row ? unseal<Run>(row.state.sealed) : null
}
async function save(id: string, ip: string, run: Run) {
  const state = JSON.stringify({ sealed: seal(run) })
  await retry(() => sql!`insert into lab_runs (id, ip, state) values (${id}, ${ip}, ${state}::jsonb)
    on conflict (id) do update set state = excluded.state`)
}

async function mandateFor(run: Run, agent: AgentWallet) {
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 86400)
  const digest = await mandateDigest(run.ownerId, agent.address, CAP, expiry, HOST)
  return issueCall(run.owner.qx, run.owner.qy, agent.address, CAP, expiry, HOST, signDigest(run.owner, digest))
}

// A public RPC can lag a block behind the transactions that just made a name, so wait until the
// name resolves to the new wallet and its mandate is visible. Otherwise the merchant refuses for
// "no such name" instead of the reason the step is about.
async function untilResolves(agent: AgentWallet & { name: string }) {
  for (let i = 0; i < 15; i++) {
    const v = await verify(agent.name).catch(() => null)
    if (v?.address?.toLowerCase() === agent.address.toLowerCase() && v.mandate) return
    await new Promise((r) => setTimeout(r, 3000))
  }
}

async function pay(agent: AgentWallet & { name: string }) {
  const r = await payOnce({ name: agent.name, privateKey: agent.key, hederaId: agent.hederaId!, pqSeed: agent.pqSeed }, new URL('/signal', BASE))
  const body = r.body as { verdict?: Verdict }
  const payment = r.payment as { success?: boolean; transaction?: string } | null
  return { status: r.status, paid: !!payment?.success, tx: payment?.transaction ?? null, checks: body?.verdict ? checks(body.verdict) : null }
}

export const lab = Router()

lab.post('/start', async (req, res) => {
  if (!sql) return fail(res, 503, 'the lab needs DATABASE_URL')
  const q = await takeQuota('demo_runs', ipOf(req), 120, 15, 7403)
  if (q !== 'ok') return fail(res, 429, q === 'ip' ? 'one lab run every 2 minutes per visitor' : 'the lab budget for this hour is spent, try later')
  try {
    const id = randomBytes(6).toString('hex')
    const owner = newSoftKey()
    const ownerId = (await ownerIdOf(owner.qx, owner.qy)) as Hex
    const bot = newAgentWallet()
    const run: Run = { owner, ownerId, ownerName: '', registry: '0x' as Address, agents: {}, done: ['start'] }
    const label = `mallory-${id}`
    const [made] = await Promise.all([
      provisionOwner({ label, ownerId, agentLabel: 'bot', agent: bot, context: 'Lab: a scraper that will be reported', extra: [await mandateFor(run, bot)] }),
      fundHedera(bot, 0.05),
    ])
    run.ownerName = made.ownerName
    run.registry = made.registry
    run.agents.bot = { ...bot, name: made.agentName }
    await save(id, ipOf(req), run)
    res.json({ id, owner: made.ownerName, ownerId, agent: made.agentName, hedera: bot.hederaId })
  } catch (err) {
    console.error('lab start failed', err)
    fail(res, 502, `lab setup failed: ${(err as Error).message.slice(0, 200)}`)
  }
})

// each step runs once per lab run, in order
function step(name: string, after: string, fn: (run: Run, id: string, req: Request) => Promise<object>) {
  lab.post(`/:id/${name}`, async (req, res) => {
    const id = req.params.id
    if (!/^[0-9a-f]{12}$/.test(id)) return fail(res, 400, 'bad lab id')
    try {
      const run = await load(id)
      if (!run) return fail(res, 404, 'no such lab run')
      if (run.done.includes(name)) return fail(res, 409, `${name} already ran`)
      if (!run.done.includes(after)) return fail(res, 409, `run ${after} first`)
      const out = await fn(run, id, req)
      run.done.push(name)
      await save(id, ipOf(req), run)
      res.type('json').send(toJSON(out))
    } catch (err) {
      console.error(`lab ${name} failed`, err)
      fail(res, 502, `${name} failed: ${(err as Error).message.slice(0, 200)}`)
    }
  })
}

step('pay', 'start', async (run) => (await untilResolves(run.agents.bot), pay(run.agents.bot)))

step('report', 'pay', async (run) => {
  const bot = run.agents.bot
  const body = (host: string) => ({ v: 1, kind: 'report', owner: run.ownerId, agent: bot.address, name: bot.name, host, reason: 'lab: scraped data and charged back' })
  const [first, second] = await Promise.all([report('merchant', body(HOST)), report('second', body('second-merchant.example'))])
  // the mirror node shows new topic messages a few seconds later
  let v = await verify(bot.name)
  for (let i = 0; i < 12 && !v.reputation?.banned; i++) {
    await new Promise((r) => setTimeout(r, 3000))
    v = await verify(bot.name)
  }
  return { reports: [first, second], banned: !!v.reputation?.banned, reporters: v.reputation?.reporters ?? 0 }
})

step('retry', 'report', async (run) => pay(run.agents.bot))

step('fresh', 'retry', async (run) => {
  const fresh = newAgentWallet()
  const [name] = await Promise.all([
    provisionAgent({ ownerName: run.ownerName, registry: run.registry, agentLabel: 'fresh', agent: fresh, context: 'Lab: the same owner with a brand-new wallet', extra: [await mandateFor(run, fresh)] }),
    fundHedera(fresh, 0.05),
  ])
  run.agents.fresh = { ...fresh, name }
  await untilResolves(run.agents.fresh)
  return { agent: name, wallet: fresh.address, ...(await pay(run.agents.fresh)) }
})
