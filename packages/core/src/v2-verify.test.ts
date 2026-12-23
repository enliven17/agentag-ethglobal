import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPublicClient, namehash, type Hex, type PublicClient } from 'viem'
import { createServer } from 'node:http'
import { checkRequest, deploymentsFromEnv, NETWORKS, readTransport, pqKeys, signRequest, verifyAgentV2, vaultRecord, type VerifyV2Input } from './v2/index.ts'

const registry = '0x00000000000000000000000000000000000000a1'
const vault = '0x00000000000000000000000000000000000000a2'
const verifier = '0x00000000000000000000000000000000000000a3'
const agent = pqKeys(`0x${'33'.repeat(32)}`)
const ownerId = `0x${'44'.repeat(32)}` as Hex
const merchantId = `0x${'55'.repeat(32)}` as Hex
const NAME = 'pq.agentag.eth'
const NOW = 1_800_000_000

type World = { text: Record<string, string>; status: number; banAt: bigint; nameNode: Hex; revoked: boolean; allowed: boolean; dailyLimit: bigint; spentToday: bigint; registered: boolean }
const world = (over: Partial<World> = {}): World => ({
  text: {
    [`${NAME}|agent-pq-key`]: `ml-dsa-87:${agent.keyId}`,
    [`${NAME}|agent-vault`]: vaultRecord(84532, vault),
    [`${NAME}|agent-owner-v2`]: ownerId,
  },
  status: 1, banAt: 0n, nameNode: namehash(NAME), revoked: false, allowed: true, dailyLimit: 2_000_000n, spentToday: 0n, registered: true, ...over,
})

function clients(w: World) {
  const ens = { getEnsText: async ({ name, key }: { name: string; key: string }) => w.text[`${name}|${key}`] ?? null } as unknown as PublicClient
  const reads: Record<string, () => unknown> = {
    isRegistered: () => w.registered,
    mandateOf: () => ({ ownerId, nameNode: w.nameNode, cap: 10_000_000n, spent: 1_000_000n, expiry: BigInt(NOW + 86400), epoch: 1, revoked: w.revoked, sessionKey: `0x${'66'.repeat(20)}` }),
    balanceOf: () => 5_000_000n,
    owners: () => ({ bond: 10n ** 15n, joinedAt: BigInt(NOW - 100), unbondAt: 0n, banAt: w.banAt, status: w.status, attested: false, paidTabs: 0, distinctMerchants: 0, day: 0n, spentToday: w.spentToday }),
    tierOf: () => [0, w.dailyLimit, w.spentToday],
    isAllowed: () => w.allowed,
  }
  const pq = { readContract: async ({ functionName }: { functionName: string }) => reads[functionName]() } as unknown as PublicClient
  return { ens, pq }
}

const run = (w: World, extra: Partial<VerifyV2Input> = {}) =>
  verifyAgentV2({ name: NAME, registry, vault, verifier, merchantId, amount: 1_000_000n, now: NOW, ...clients(w), ...extra })
const check = (v: Awaited<ReturnType<typeof run>>, id: string) => v.checks.find((c) => c.id === id)?.ok

test('passes when ENS, vault, binding, mandate, owner and tier agree', async () => {
  const v = await run(world())
  assert.equal(v.allowed, true, JSON.stringify(v.checks))
  assert.deepEqual(v.checks.map((c) => c.id), ['name', 'key', 'vault', 'binding', 'mandate', 'merchant', 'budget', 'owner', 'tier'])
  assert.equal(v.agentId, agent.keyId)
})

test('binding also passes through the parent agent-owner record', async () => {
  const w = world()
  delete w.text[`${NAME}|agent-owner-v2`]
  w.text['agentag.eth|agent-owner'] = ownerId
  assert.equal(check(await run(w), 'binding'), true)
})

test('a name pointed at an agent whose owner did not sign it fails binding', async () => {
  const v = await run(world({ nameNode: namehash('other.agentag.eth') }))
  assert.equal(check(v, 'binding'), false)
  assert.equal(v.allowed, false)
})

test('a key that is not registered on-chain fails key', async () => {
  assert.equal(check(await run(world({ registered: false })), 'key'), false)
})

test('pending ban fails owner with the ban time in detail', async () => {
  const v = await run(world({ status: 3, banAt: BigInt(NOW + 120) }))
  const owner = v.checks.find((c) => c.id === 'owner')
  assert.equal(owner?.ok, false)
  assert.match(owner?.detail ?? '', /ban pending until/)
})

test('amount above the tier limit fails tier even with mandate room', async () => {
  assert.equal(check(await run(world({ spentToday: 1_500_000n })), 'tier'), false)
})

test('a vault on another chain fails vault', async () => {
  const w = world()
  w.text[`${NAME}|agent-vault`] = vaultRecord(11155111, vault)
  assert.equal(check(await run(w), 'vault'), false)
})

test('a merchant outside the mandate fails merchant', async () => {
  assert.equal(check(await run(world({ allowed: false })), 'merchant'), false)
})

test('request signatures: good, stale, wrong key, tampered path', () => {
  const hdr = signRequest(agent, NAME, 'GET', '/v2/signal', NOW)
  assert.equal(checkRequest(hdr, 'GET', '/v2/signal', agent.keyId, NOW).ok, true)
  assert.equal(checkRequest(hdr, 'GET', '/v2/signal', agent.keyId, NOW + 1000).status, 401)
  assert.equal(checkRequest({ ...hdr, sig: undefined }, 'GET', '/v2/signal', agent.keyId, NOW).status, 401)
  assert.equal(checkRequest(hdr, 'GET', '/v2/signal', ownerId, NOW).status, 403)
  assert.equal(checkRequest(hdr, 'GET', '/v2/other', agent.keyId, NOW).status, 403)
})

// ---- more than one chain ----

const fuji = { chainId: 43113, verifier, registry, vault } as const
const elsewhere = (status: number | 'down') => [{ deployment: fuji, pub: { readContract: async (a: { functionName: string }) => {
  if (status === 'down') throw new Error('unreachable')
  return clients(world({ status })).pq.readContract(a as never)
} } as unknown as PublicClient }]

test('an owner banned, or about to be, on another chain is refused here', async () => {
  for (const status of [3, 4, 5]) {
    const v = await run(world(), { elsewhere: elsewhere(status) })
    assert.equal(check(v, 'owner'), true)
    assert.equal(check(v, 'elsewhere'), false)
    assert.equal(v.allowed, false)
  }
})

test('never having enrolled on the other chain is fine', async () => {
  for (const status of [0, 1]) assert.equal((await run(world(), { elsewhere: elsewhere(status) })).allowed, true)
})

test('an unreachable registry fails the check: a ban there cannot be ruled out', async () => {
  const c = (await run(world(), { elsewhere: elsewhere('down') })).checks.find((x) => x.id === 'elsewhere')
  assert.equal(c?.ok, false)
  assert.match(c?.detail ?? '', /Avalanche Fuji: registry unreachable/)
})

test('deployments from env: Base keeps its plain names, other chains carry their id, partial ones are ignored', () => {
  const base = { V2_VERIFIER: '0x1', V2_REGISTRY: '0x2', V2_VAULT: '0x3' }
  assert.deepEqual(deploymentsFromEnv(base).map((d) => d.chainId), [84532])
  assert.deepEqual(deploymentsFromEnv({ ...base, V2_43113_VAULT: '0x6' }).map((d) => d.chainId), [84532])
  assert.deepEqual(deploymentsFromEnv({ ...base, V2_43113_VERIFIER: '0x4', V2_43113_REGISTRY: '0x5', V2_43113_VAULT: '0x6' }).map((d) => [d.chainId, d.vault]), [[84532, '0x3'], [43113, '0x6']])
})

test('reads move to a backup when the first RPC is down, but not away from one the operator chose', async () => {
  const server = createServer((_q, r) => r.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x7b' })))
  await new Promise<void>((r) => server.listen(0, () => r()))
  const up = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const was = { ...NETWORKS[43113] }
  Object.assign(NETWORKS[43113], { rpc: 'http://127.0.0.1:9', backups: [up] })
  try {
    assert.equal(await createPublicClient({ transport: readTransport(43113) }).getBlockNumber(), 123n)
    await assert.rejects(createPublicClient({ transport: readTransport(43113, 'http://127.0.0.1:19') }).getBlockNumber())
  } finally {
    Object.assign(NETWORKS[43113], was)
    server.close()
  }
})
