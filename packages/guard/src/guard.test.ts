import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Request, Response } from 'express'
import { privateKeyToAccount } from 'viem/accounts'
import { agentMessage, pqCommit, pqKeys, pqSign, type Verdict, type verifyAgent } from '@agentag/core'
import { agentag, payerIsAgent, type AgentagOptions } from './index.ts'

const account = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const otherAccount = privateKeyToAccount(`0x${'22'.repeat(32)}`)
const keys = pqKeys('33'.repeat(32))
const name = 'bot.owner.eth'
const options = { mandateAddress: account.address, topicId: '0.0.123', host: 'shop.example', amount: 100_000n }

function verdict(overrides: Partial<Verdict> = {}): Verdict {
  return {
    name, parent: 'owner.eth', address: account.address, context: null, status: null,
    endpoint: null, pq: pqCommit(keys.publicKey), owner: 'owner',
    mandate: { cap: 1_000_000n, expiry: 2_000_000_000, revoked: false, scope: ['shop.example'] },
    reputation: null, trust: null, identity: null, payments: null, accounts: [], delegation: null,
    checks: [{ id: 'mandate', ok: true, label: 'Mandate is active' }], allowed: true,
    ...overrides,
  }
}

async function headers(signer = account, ts = String(Math.floor(Date.now() / 1000))) {
  const message = agentMessage(name, 'GET', '/signal', ts)
  return {
    'x-agent-name': name,
    'x-agent-ts': ts,
    'x-agent-sig': await signer.signMessage({ message }),
    'x-agent-pq-key': Buffer.from(keys.publicKey).toString('base64'),
    'x-agent-pq-sig': Buffer.from(pqSign(keys.secretKey, message)).toString('base64'),
  }
}

async function run(requestHeaders: Record<string, string>, overrides: Partial<AgentagOptions> = {}, result = verdict()) {
  const calls: Parameters<typeof verifyAgent>[0][] = []
  const req = {
    method: 'GET', originalUrl: '/signal?asset=HBAR',
    header: (key: string) => requestHeaders[key],
  } as Request
  const res = {
    statusCode: 200, body: undefined as unknown, contentType: '', locals: {} as { agentag?: Verdict },
    status(code: number) {
      this.statusCode = code
      return this
    },
    json(body: unknown) {
      this.body = body
      return this
    },
    type(value: string) {
      this.contentType = value
      return this
    },
    send(body: string) {
      this.body = JSON.parse(body)
      return this
    },
  }
  let nextCalls = 0
  const verify: typeof verifyAgent = async (input) => {
    calls.push(input)
    return result
  }
  await agentag({ ...options, verify, ...overrides })(req, res as unknown as Response, () => { nextCalls++ })
  return { res, calls, nextCalls, result }
}

test('missing identity headers returns the merchant 401 response', async () => {
  const { res, calls, nextCalls } = await run({})
  assert.equal(res.statusCode, 401)
  assert.deepEqual(res.body, { error: 'agent identity required', headers: ['x-agent-name', 'x-agent-sig', 'x-agent-ts'] })
  assert.equal(calls.length, 0)
  assert.equal(nextCalls, 0)
})

test('timestamps outside the default skew return 401', async () => {
  for (const offset of [-600, 600]) {
    const { res, calls, nextCalls } = await run(await headers(account, String(Math.floor(Date.now() / 1000) + offset)))
    assert.equal(res.statusCode, 401)
    assert.deepEqual(res.body, { error: 'stale signature' })
    assert.equal(calls.length, 0)
    assert.equal(nextCalls, 0)
  }
})

test('valid hybrid signatures set locals and call next with the query excluded', async () => {
  const { res, calls, nextCalls, result } = await run(await headers())
  assert.equal(res.statusCode, 200)
  assert.equal(res.body, undefined)
  assert.equal(res.locals.agentag, result)
  assert.equal(nextCalls, 1)
  assert.deepEqual(result.checks.slice(0, 2), [
    { id: 'key', ok: true, label: 'Request signed by the agent key' },
    { id: 'pq-key', ok: true, label: 'Request signed by its post-quantum key' },
  ])
  assert.equal(result.checks[2].id, 'mandate')
  assert.deepEqual(calls, [{ ...options, name, rpcUrl: undefined }])
})

test('a different wallet fails the key check and serializes bigints in the 403 verdict', async () => {
  const { res, nextCalls } = await run(await headers(otherAccount))
  assert.equal(res.statusCode, 403)
  assert.equal(res.contentType, 'json')
  const body = res.body as {
    error: string
    verdict: { allowed: boolean, checks: Verdict['checks'], mandate: { cap: string } }
  }
  assert.equal(body.error, 'agent not trusted')
  assert.equal(body.verdict.allowed, false)
  assert.equal(body.verdict.checks[0].ok, false)
  assert.equal(body.verdict.checks[1].ok, true)
  assert.equal(body.verdict.mandate.cap, '1000000')
  assert.equal(res.locals.agentag, undefined)
  assert.equal(nextCalls, 0)
})

test('a missing post-quantum signature returns 403', async () => {
  const signed = await headers()
  const { 'x-agent-pq-sig': _, ...missing } = signed
  const { res, nextCalls, result } = await run(missing)
  assert.equal(res.statusCode, 403)
  assert.equal(result.checks[0].ok, true)
  assert.equal(result.checks[1].ok, false)
  assert.equal(nextCalls, 0)
})

test('an untrusted verdict stays denied even with valid signatures', async () => {
  const { res, nextCalls, result } = await run(await headers(), {}, verdict({ allowed: false }))
  assert.equal(res.statusCode, 403)
  assert.equal(result.allowed, false)
  assert.ok(result.checks.slice(0, 2).every((check) => check.ok))
  assert.equal(nextCalls, 0)
})

test('custom skew is used before verification', async () => {
  const { res, calls } = await run(await headers(account, String(Math.floor(Date.now() / 1000) - 60)), { maxSkewSeconds: 30 })
  assert.equal(res.statusCode, 401)
  assert.equal(calls.length, 0)
})

test('request amounts and verification options reach the verifier', async () => {
  const { res, calls } = await run(await headers(), {
    amount: (req) => req.method === 'GET' ? 42n : 0n,
    rpcUrl: 'https://rpc.example',
    verifyOptions: { trusted: ['0.0.456'], trustPolicy: 'strict' },
  })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [{ ...options, name, amount: 42n, rpcUrl: 'https://rpc.example', trusted: ['0.0.456'], trustPolicy: 'strict' }])
})

test('verification errors return the merchant 502 response', async () => {
  const { res, nextCalls } = await run(await headers(), { verify: async () => { throw new Error('unavailable') } })
  assert.equal(res.statusCode, 502)
  assert.deepEqual(res.body, { error: 'could not verify agent' })
  assert.equal(res.locals.agentag, undefined)
  assert.equal(nextCalls, 0)
})

test('payerIsAgent compares the mirror alias to the agent address', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(url.endsWith('/api/v1/accounts/0.0.789'))
    return new Response(JSON.stringify({ evm_address: account.address.toUpperCase() }))
  })
  assert.equal(await payerIsAgent('0.0.789', verdict()), true)
  assert.equal(await payerIsAgent('0.0.789', verdict({ address: otherAccount.address })), false)
  assert.equal(fetch.mock.callCount(), 2)
})

test('payerIsAgent rejects an absent agent address without a lookup', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected lookup') })
  assert.equal(await payerIsAgent('0.0.789', verdict({ address: null })), false)
  assert.equal(fetch.mock.callCount(), 0)
})

test('payerIsAgent rejects an account without a mirror alias', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  assert.equal(await payerIsAgent('0.0.789', verdict()), false)
})

test('a non-numeric timestamp is refused as stale', async () => {
  const { agentag } = await import('./index.ts')
  const res = { statusCode: 200, body: undefined as unknown, status(c: number) { this.statusCode = c; return this }, json(b: unknown) { this.body = b; return this } }
  const req = { header: (h: string) => ({ 'x-agent-name': 'a.b.eth', 'x-agent-sig': '0x01', 'x-agent-ts': 'NaN' } as Record<string, string>)[h] }
  let called = false
  await agentag({ mandateAddress: '0x0000000000000000000000000000000000000001', topicId: '0.0.1', host: 'h', amount: 1n, verify: async () => { called = true; throw new Error('should not verify') } })(req as never, res as never, () => {})
  assert.equal(res.statusCode, 401)
  assert.equal(called, false)
})
