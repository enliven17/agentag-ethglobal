// Everything v2 lives under /v2, next to the unchanged v1 merchant.
import { Router, type NextFunction, type Request, type Response } from 'express'
import { keccak256, toHex } from 'viem'
import { toJSON, v2 } from '@agentag/core'
import { V2_CONFIG } from 'setup/v2/config'
import { signal, tabs } from './signal.ts'
import { chain, chainFrom, chainIds, deployment, enabled, explorer, merchant, verify } from './state.ts'
import { lab } from './lab.ts'
import { create } from './create.ts'

export const v2Routes = Router()

// async handlers: an RPC failure becomes a 502 with a short reason, not an unhandled rejection
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).catch((err: Error) => {
    console.error(`v2 ${req.method} ${req.path} failed`, err)
    if (res.headersSent) return next(err)
    res.status(502).json({ error: 'v2 request failed', detail: err.message.slice(0, 300) })
  })

// an unset secret must lock the route, not make 'Bearer undefined' the password
const authorized = (req: Request, key: string) => !!process.env[key] && req.header('authorization') === `Bearer ${process.env[key]}`

v2Routes.use((_req, res, next) => (enabled() ? next() : res.status(503).json({ error: 'v2 is not configured on this merchant' })))

v2Routes.get('/', (_req, res) => {
  const d = deployment()
  res.json({
    name: 'agentag merchant, v2',
    about: 'Owners are bonded in USDC, mandates are enforced by the vault that holds the agent\'s funds, and payments are tabs. ML-DSA-87 signs everything that carries authority; a limited session key signs payments.',
    chain: `eip155:${d.chainId}`,
    verifier: d.verifier,
    registry: d.registry,
    vault: d.vault,
    merchantId: merchant().keyId,
    price: V2_CONFIG.price.toString(),
    tabAmount: V2_CONFIG.tabAmount.toString(),
    // the fields above describe the first chain; every chain this merchant takes payment on is here
    chains: chainIds().map((id) => ({ ...deployment(id), chain: `eip155:${id}`, name: v2.networkOf(id).name, explorer: v2.networkOf(id).explorer, symbol: v2.SYMBOL, decimals: v2.DECIMALS, asset: v2.networkOf(id).usdc, price: V2_CONFIG.price.toString(), tabAmount: V2_CONFIG.tabAmount.toString() })),
    endpoints: {
      'GET /v2/signal': '402 with the agentag-tab terms',
      'POST /v2/signal': 'paid per call: body {agent: {name, ts, sig, key}, payment}',
      'GET /v2/verify?name=&chain=': 'verifyAgentV2 for any name',
      'POST /v2/report': 'Bearer REPORT_TOKEN, body {name, reason}: this merchant reports the owner on-chain',
      'POST /v2/tabs/close': 'Bearer CRON_SECRET: collects every voucher held and refunds expired tabs',
      'POST /v2/lab/start …': 'the v2 ban lab: bond, tab, two reports, challenge window, slash',
      'POST /v2/create/start …': 'make your own v2 agent, owned by an ML-DSA-87 key derived from your passkey',
    },
  })
})

v2Routes.get('/verify', wrap(async (req, res) => {
  const name = String(req.query.name ?? '')
  if (!v2.isAgentName(name)) return res.status(400).json({ error: 'name required' })
  const chainId = chainFrom(req.query.chain)
  if (!chainId) return res.status(400).json({ error: 'this merchant is not on that chain' })
  res.type('json').send(toJSON({ verdict: await verify(name, BigInt(String(req.query.amount ?? V2_CONFIG.price)), chainId) }))
}))

v2Routes.use('/signal', (req, res, next) => tabs().middleware(req, res, next))
v2Routes.post('/signal', wrap(signal))

// a merchant flags an owner on-chain; two distinct merchants start the challenge window
v2Routes.post('/report', wrap(async (req, res) => {
  if (!authorized(req, 'REPORT_TOKEN')) return res.status(401).end()
  const { name, reason } = req.body ?? {}
  if (typeof name !== 'string' || typeof reason !== 'string' || reason.length > 280) return res.status(400).json({ error: 'name and reason (max 280 chars) required' })
  const chainId = chainFrom(req.body.chain)
  if (!chainId) return res.status(400).json({ error: 'this merchant is not on that chain' })
  const verdict = await verify(name, 0n, chainId)
  if (!verdict.ownerId) return res.status(404).json({ error: 'no v2 mandate for this agent' })
  const d = deployment(chainId)
  const m = merchant()
  const reasonHash = keccak256(toHex(reason))
  const nonce = await v2.nonceOf(chain(chainId).pub, d, 'registry', m.keyId)
  const call = v2.calls.report(d, m.keyId, verdict.ownerId, reasonHash, v2.signDigest(m.secretKey, v2.digests.report(d, m.keyId, nonce, verdict.ownerId, reasonHash)))
  const refused = await chain(chainId).refusal(call)
  if (refused) return res.status(409).json({ error: `the registry refused the report: ${refused}` })
  const [r] = await chain(chainId).send([call])
  res.json({ ok: true, owner: verdict.ownerId, tx: explorer(r.transactionHash, chainId) })
}))

// Vercel cron calls with GET and the same bearer token
const closeDue = wrap(async (req, res) => {
  if (!authorized(req, 'CRON_SECRET')) return res.status(401).end()
  const { settled, failed } = await tabs().settleDue({ all: true })
  res.json({ settled: settled.map((x) => explorer(x.tx, x.chainId)), failed })
})
v2Routes.get('/tabs/close', closeDue)
v2Routes.post('/tabs/close', closeDue)

v2Routes.use('/lab', lab)
v2Routes.use('/create', create)
