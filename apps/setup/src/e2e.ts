// End to end against the live stack: Sepolia (ENSv2, AgentMandate), Hedera (HCS, x402) and both servers.
// Needs pnpm merchant and pnpm dev running. Run: pnpm e2e
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { privateKeyToAccount } from 'viem/accounts'
import { agentMessage, pqCommit, pqKeys, pqSign, verifyAgent, type Check, trustedReporters } from '@agentag/core'
import { readEnv } from './env.ts'

const env = readEnv()
const MERCHANT = env.MERCHANT_URL || 'http://localhost:4021'
const WEB = process.env.WEB_URL || 'http://localhost:3000'
const NAME = env.AGENT_ENS_NAME
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY as `0x${string}`)
const pq = pqKeys(env.AGENT_PQ_SEED)
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')
const now = () => Math.floor(Date.now() / 1000).toString()

type Headers = Record<string, string>
async function signed(opts: { name?: string; path?: string; ts?: string; ecdsa?: boolean; pqKey?: Uint8Array; pqSecret?: Uint8Array; pqPath?: string } = {}): Promise<Headers> {
  const name = opts.name ?? NAME
  const ts = opts.ts ?? now()
  const message = agentMessage(name, 'GET', opts.path ?? '/signal', ts)
  const sig = opts.ecdsa === false ? `0x${'11'.repeat(65)}` : await agent.signMessage({ message })
  const h: Headers = { 'x-agent-name': name, 'x-agent-sig': sig, 'x-agent-ts': ts }
  if (opts.pqSecret !== undefined || opts.pqKey !== undefined) {
    h['x-agent-pq-key'] = b64(opts.pqKey ?? pq.publicKey)
    h['x-agent-pq-sig'] = b64(pqSign(opts.pqSecret ?? pq.secretKey, agentMessage(name, 'GET', opts.pqPath ?? '/signal', ts)))
  }
  return h
}

const call = (headers: Headers) => fetch(`${MERCHANT}/signal`, { headers })
const failed = async (res: Response) => ((await res.json()).verdict?.checks as Check[]).filter((c) => !c.ok).map((c) => c.id)

test('on chain: the agent passes every identity check, the post-quantum key included', async () => {
  const v = await verifyAgent({ name: NAME, mandateAddress: env.MANDATE_ADDRESS as `0x${string}`, topicId: env.HCS_TOPIC_ID, rpcUrl: env.SEPOLIA_RPC_URL || undefined, trusted: trustedReporters(env.TRUSTED_REPORTERS) })
  assert.deepEqual(v.checks.filter((c) => !c.ok).map((c) => c.id), [])
  assert.equal(v.pq, pqCommit(pq.publicKey), 'ENS holds the commitment to this exact ML-DSA key')
})

test('merchant: no identity headers is 401', async () => {
  assert.equal((await fetch(`${MERCHANT}/signal`)).status, 401)
})

test('merchant: a stale timestamp is 401', async () => {
  assert.equal((await call(await signed({ ts: String(Number(now()) - 3600), pqSecret: pq.secretKey }))).status, 401)
})

test('merchant: hybrid signed request clears the guard and reaches the x402 paywall', async () => {
  assert.equal((await call(await signed({ pqSecret: pq.secretKey }))).status, 402)
})

test('merchant: a wrong wallet signature is refused even with a good ML-DSA signature', async () => {
  const res = await call(await signed({ ecdsa: false, pqSecret: pq.secretKey }))
  assert.equal(res.status, 403)
  assert.deepEqual(await failed(res), ['key'])
})

test('quantum: a valid wallet signature alone is refused', async () => {
  const res = await call(await signed())
  assert.equal(res.status, 403)
  assert.deepEqual(await failed(res), ['pq-key'])
})

test('quantum: an ML-DSA key that ENS does not commit to is refused', async () => {
  const other = pqKeys('ab'.repeat(32))
  const res = await call(await signed({ pqKey: other.publicKey, pqSecret: other.secretKey }))
  assert.equal(res.status, 403)
  assert.deepEqual(await failed(res), ['pq-key'])
})

test('quantum: an ML-DSA signature over another path cannot be replayed', async () => {
  const res = await call(await signed({ pqSecret: pq.secretKey, pqPath: '/elsewhere' }))
  assert.equal(res.status, 403)
  assert.deepEqual(await failed(res), ['pq-key'])
})

test('merchant: a name with no agent behind it is refused', async () => {
  const res = await call(await signed({ name: 'nobody.agentag.eth', pqSecret: pq.secretKey }))
  assert.equal(res.status, 403)
})

test('web: pages and the verify API serve the live verdict', async () => {
  for (const path of ['/', '/agent', '/console', '/docs', `/agent/${NAME}`]) assert.equal((await fetch(WEB + path)).status, 200, path)
  const res = await fetch(`${WEB}/api/verify?name=${NAME}`)
  assert.equal(res.status, 200)
  const { verdict } = await res.json()
  assert.equal(verdict.checks.find((c: Check) => c.id === 'quantum')?.ok, true)
  assert.equal((await fetch(`${WEB}/api/verify?name=not-a-name`)).status, 400)
})

test('x402: the agent pays on Hedera with a hybrid signature and the receipt settles', { timeout: 120_000 }, () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url))
  const run = spawnSync('pnpm', ['agent'], { cwd: root, shell: true, encoding: 'utf8', timeout: 110_000 })
  const out = run.stdout + run.stderr
  assert.match(out, /^200 /m, out)
  assert.match(out, /success: true/, out)
})
