import express, { type RequestHandler } from 'express'
import { paymentMiddleware } from '@x402/express'
import { x402ResourceServer, HTTPFacilitatorClient } from '@x402/core/server'
import { ExactHederaScheme } from '@x402/hedera/exact/server'
import { verifyMessage, type Address } from 'viem'
import { agentMessage, hederaEvmAddress, pqVerify, toJSON, verifyAgent, type Verdict } from '@agentag/core'
import { payOnce, type AgentKeys } from 'agent/pay'
import { MODEL, runAgent } from './brain.ts'
import { neon } from '@neondatabase/serverless'
import { submit } from './hcs.ts'

const env = (k: string) => {
  const v = process.env[k]
  if (!v) throw new Error(`${k} is required`)
  return v
}
const MANDATE = env('MANDATE_ADDRESS') as Address
const TOPIC = env('HCS_TOPIC_ID')
const PAY_TO = env('MERCHANT_HEDERA_ID')
const BASE = process.env.MERCHANT_URL ?? 'http://localhost:4021'
const HOST = new URL(BASE).hostname
const PRICE = 100_000n // tinybars, 0.001 HBAR
const MAX_SKEW = 300

type Ctx = { transportContext?: unknown }
const agentName = (ctx: Ctx) =>
  (ctx.transportContext as { request?: { adapter: { getHeader(h: string): string | undefined } } } | undefined)?.request?.adapter.getHeader('x-agent-name')

// verdicts by agent name, filled by the guard and read by the payment hooks
const seen = new Map<string, Verdict>()

const guard: RequestHandler = async (req, res, next) => {
  const name = req.header('x-agent-name')
  const sig = req.header('x-agent-sig') as `0x${string}` | undefined
  const ts = req.header('x-agent-ts')
  if (!name || !sig || !ts) {
    res.status(401).json({ error: 'agent identity required', headers: ['x-agent-name', 'x-agent-sig', 'x-agent-ts'] })
    return
  }
  if (Math.abs(Date.now() / 1000 - Number(ts)) > MAX_SKEW) {
    res.status(401).json({ error: 'stale signature' })
    return
  }
  try {
    const verdict = await verifyAgent({ name, mandateAddress: MANDATE, topicId: TOPIC, host: HOST, amount: PRICE, rpcUrl: process.env.SEPOLIA_RPC_URL })
    const message = agentMessage(name, req.method, req.originalUrl.split('?')[0], ts)
    const signed = !!verdict.address && (await verifyMessage({ address: verdict.address, message, signature: sig }).catch(() => false))
    const b = (h: string) => Buffer.from(req.header(h) ?? '', 'base64')
    const pqSigned = pqVerify(verdict.pq, b('x-agent-pq-key'), message, b('x-agent-pq-sig'))
    verdict.checks.unshift(
      { id: 'key', ok: signed, label: 'Request signed by the agent key' },
      { id: 'pq-key', ok: pqSigned, label: 'Request signed by its post-quantum key' },
    )
    verdict.allowed &&= signed && pqSigned
    if (!verdict.allowed) {
      res.status(403).type('json').send(toJSON({ error: 'agent not trusted', verdict }))
      return
    }
    seen.set(verdict.name, verdict)
    next()
  } catch (err) {
    console.error('verify failed', err)
    res.status(502).json({ error: 'could not verify agent' })
  }
}

const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: process.env.FACILITATOR_URL ?? 'https://api.testnet.blocky402.com' }))
  .register('hedera:*', new ExactHederaScheme())
  // the Hedera account that pays must hold the same key as the agent's ENS address
  .onAfterVerify(async (ctx) => {
    if (!ctx.result.isValid) return
    const name = agentName(ctx)
    const verdict = name ? seen.get(name) : undefined
    const payer = ctx.result.payer
    if (!verdict?.address || !payer || (await hederaEvmAddress(payer)) !== verdict.address.toLowerCase()) {
      return { abort: true as const, reason: 'payer_not_agent', message: `payer ${payer} is not ${name}` }
    }
  })
  .onAfterSettle(async (ctx) => {
    const name = agentName(ctx)
    const verdict = name ? seen.get(name) : undefined
    if (!verdict?.owner || !verdict.address) return
    const receipt = { v: 1, kind: 'receipt', owner: verdict.owner, agent: verdict.address, name: verdict.name, host: HOST, amount: (ctx.result.amount ?? PRICE).toString(), tx: ctx.result.transaction }
    // awaited: on a serverless host the function may stop once the response is sent
    await submit(TOPIC, receipt).catch((err) => console.error('receipt not logged', err))
  })

const app = express()
// behind Vercel's edge req.ip comes from x-forwarded-for; a directly exposed server must not trust it
if (process.env.VERCEL) app.set('trust proxy', true)
app.use(express.json())

// open to any agent or browser: no cookies are used, and the x402 headers must be readable
app.use((req, res, next) => {
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-headers', '*')
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
  res.setHeader('access-control-expose-headers', '*')
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }
  next()
})

app.get('/', (_req, res) =>
  res.json({
    name: 'agentag merchant',
    about: 'x402 merchant on Hedera testnet. It checks the paying agent: ENS name, owner passkey, mandate, owner record and a hybrid post-quantum signature.',
    endpoints: {
      'GET /signal': `paid, ${PRICE} tinybars over x402, needs x-agent-name, x-agent-ts, x-agent-sig, x-agent-pq-key, x-agent-pq-sig`,
      'POST /demo/pay': 'runs the demo agent once against /signal and returns the verdict and payment',
      'POST /agent/run': 'body {task}: the demo agent, an LLM, checks its own mandate, then decides whether to pay',
      'GET /health': 'liveness',
    },
    payTo: PAY_TO,
    topic: TOPIC,
    mandate: MANDATE,
    docs: 'https://agentag-eth.vercel.app/docs',
  }),
)

app.get('/health', (_req, res) => res.json({ ok: true, payTo: PAY_TO, price: PRICE.toString() }))

app.use('/signal', guard)
app.use(
  paymentMiddleware(
    {
      'GET /signal': {
        accepts: { scheme: 'exact', network: 'hedera:testnet', payTo: PAY_TO, price: { amount: PRICE.toString(), asset: '0.0.0' } },
        description: 'HBAR market signal, paid per call',
      },
    },
    server,
  ),
)

app.get('/signal', async (_req, res) => {
  const r = await fetch('https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate').then((x) => x.json()).catch(() => null)
  const rate = r?.current_rate ? r.current_rate.cent_equivalent / r.current_rate.hbar_equivalent / 100 : null
  res.json({ asset: 'HBAR', usd: rate, at: new Date().toISOString() })
})

// a merchant flags an agent; the report lands on the owner's record, not the wallet's
app.post('/report', async (req, res) => {
  if (req.header('authorization') !== `Bearer ${env('REPORT_TOKEN')}`) {
    res.status(401).end()
    return
  }
  const { name, reason } = req.body ?? {}
  if (typeof name !== 'string' || typeof reason !== 'string' || reason.length > 280) {
    res.status(400).json({ error: 'name and reason (max 280 chars) required' })
    return
  }
  try {
    const verdict = await verifyAgent({ name, mandateAddress: MANDATE, topicId: TOPIC, rpcUrl: process.env.SEPOLIA_RPC_URL })
    if (!verdict.owner || !verdict.address) {
      res.status(404).json({ error: 'no mandate for this agent' })
      return
    }
    const tx = await submit(TOPIC, { v: 1, kind: 'report', owner: verdict.owner, agent: verdict.address, name: verdict.name, host: HOST, reason })
    res.json({ ok: true, tx })
  } catch (err) {
    console.error('report failed', err)
    res.status(502).json({ error: 'report not recorded' })
  }
})

// Anyone can make the demo agent pay once, so judges and other teams see a live x402 payment
// and its HCS receipt. Each call spends 0.001 testnet HBAR, so it is rate limited per IP and overall.
const demoHits = new Map<string, number>()
let demoWindow = { start: Date.now(), count: 0 }
const DEMO_PER_IP_MS = 20_000
const DEMO_PER_HOUR = 120

// Quotas live in Postgres when DATABASE_URL is set, so every serverless instance shares them.
// One statement counts and inserts, so two instances cannot both take the last slot.
const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null
let ready: Promise<unknown> | null = null

async function demoLimit(ip: string): Promise<string | null> {
  if (!sql) return memoryLimit(ip)
  ready ??= sql`create table if not exists demo_runs (id bigserial primary key, ip text not null, at timestamptz not null default now())`.catch((e) => {
    ready = null
    throw e
  })
  await ready
  const rows = await sql.transaction((tx) => [
    tx`select pg_advisory_xact_lock(7402)`,
    tx`insert into demo_runs (ip)
      select ${ip} where
        (select count(*) from demo_runs where ip = ${ip} and at > now() - interval '20 seconds') = 0
        and (select count(*) from demo_runs where at > now() - interval '1 hour') < ${DEMO_PER_HOUR}
      returning id`,
  ])
  if ((rows[1] as unknown[]).length) return null
  const [{ mine }] = (await sql`select count(*)::int as mine from demo_runs where ip = ${ip} and at > now() - interval '20 seconds'`) as { mine: number }[]
  return mine ? 'one demo run every 20 seconds per visitor' : 'demo budget for this hour is spent, try later'
}

function memoryLimit(ip: string): string | null {
  const now = Date.now()
  if (now - (demoHits.get(ip) ?? 0) < DEMO_PER_IP_MS) return 'one demo run every 20 seconds per visitor'
  if (now - demoWindow.start > 3_600_000) demoWindow = { start: now, count: 0 }
  if (demoWindow.count >= DEMO_PER_HOUR) return 'demo budget for this hour is spent, try later'
  demoHits.set(ip, now)
  demoWindow.count++
  return null
}

function demoKeys(): AgentKeys | null {
  const k = { name: process.env.AGENT_ENS_NAME, privateKey: process.env.AGENT_PRIVATE_KEY as `0x${string}` | undefined, hederaId: process.env.AGENT_HEDERA_ID, pqSeed: process.env.AGENT_PQ_SEED }
  return k.name && k.privateKey && k.hederaId && k.pqSeed ? (k as AgentKeys) : null
}

app.post('/demo/pay', async (req, res) => {
  const keys = demoKeys()
  if (!keys) {
    res.status(503).json({ error: 'demo agent is not configured' })
    return
  }
  const limited = await demoLimit(req.ip ?? 'unknown')
  if (limited) {
    res.status(429).json({ error: limited })
    return
  }
  try {
    const result = await payOnce(keys, new URL('/signal', BASE))
    res.status(result.status === 200 ? 200 : 502).type('json').send(toJSON({ agent: keys.name, ...result }))
  } catch (err) {
    console.error('demo payment failed', err)
    res.status(502).json({ error: 'demo payment failed', detail: (err as Error).message.slice(0, 300) })
  }
})

// The demo agent with an LLM in the loop: it reads its own mandate, decides, and pays or declines
app.post('/agent/run', async (req, res) => {
  const keys = demoKeys()
  if (!keys) {
    res.status(503).json({ error: 'demo agent is not configured' })
    return
  }
  const task = typeof req.body?.task === 'string' ? req.body.task.trim().slice(0, 400) : ''
  if (!task) {
    res.status(400).json({ error: 'task (string, up to 400 chars) required' })
    return
  }
  const limited = await demoLimit(req.ip ?? 'unknown')
  if (limited) {
    res.status(429).json({ error: limited })
    return
  }
  try {
    const out = await runAgent({ task, keys, merchant: BASE, mandate: MANDATE, topic: TOPIC, rpcUrl: process.env.SEPOLIA_RPC_URL })
    res.type('json').send(toJSON({ agent: keys.name, task, ...out }))
  } catch (err) {
    console.error('agent run failed', err)
    res.status(502).json({ error: 'agent run failed', model: MODEL, detail: (err as Error).message.slice(0, 300) })
  }
})

export default app
