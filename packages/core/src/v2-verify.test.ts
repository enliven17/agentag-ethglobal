import assert from 'node:assert/strict'
import { test } from 'node:test'
import { namehash, type Hex, type PublicClient } from 'viem'
import { checkRequest, pqKeys, signRequest, verifyAgentV2, vaultRecord, type VerifyV2Input } from './v2/index.ts'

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
    mandateOf: () => ({ ownerId, nameNode: w.nameNode, cap: 10_000_000n, spent: 1_000_000n, expiry: BigInt(NOW + 86400), epoch: 1, revoked: w.revoked }),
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
  const h = signRequest(agent, NAME, 'GET', '/v2/signal', NOW)
  const hdr = { name: h['x-agent-name'], ts: h['x-agent-ts'], sig: h['x-agent-pq-sig'], key: h['x-agent-pq-pubkey'] }
  assert.equal(checkRequest(hdr, 'GET', '/v2/signal', agent.keyId, NOW).ok, true)
  assert.equal(checkRequest(hdr, 'GET', '/v2/signal', agent.keyId, NOW + 1000).status, 401)
  assert.equal(checkRequest({ ...hdr, sig: undefined }, 'GET', '/v2/signal', agent.keyId, NOW).status, 401)
  assert.equal(checkRequest(hdr, 'GET', '/v2/signal', ownerId, NOW).status, 403)
  assert.equal(checkRequest(hdr, 'GET', '/v2/other', agent.keyId, NOW).status, 403)
})
