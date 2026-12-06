import { test } from 'node:test'
import assert from 'node:assert/strict'
import { interop, KEYS, registrationKey } from './config.ts'
import { summarize, parseMessage, trustedReporters, DEFAULT_TRUSTED_REPORTERS, type Entry } from './reputation.ts'
import { inScope, verifyAgent } from './verify.ts'
import { ownerTrust, DEFAULT_TRUST_POLICY } from './trust.ts'
import { decodeRegistration, registrationFile } from './identity.ts'
import { consentDomain, consentTypes, decodePaymentPreference, encodePaymentPreference, interopAsset, ownedAccountRecords, readOwnedAccounts } from './ensip.ts'
import { hashDomain, keccak256, toHex, namehash } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { PQ_ALG, pqCommit, pqKeys, pqSign, pqVerify } from './pq.ts'

test('ERC-7930 matches the ENSIP-25 mainnet example', () => {
  assert.equal(interop(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432'), '0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432')
  assert.equal(
    registrationKey(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432', 167),
    'agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]',
  )
  assert.equal(interop(11155111, '0x8004A818BFB912233c491871b3d84c89A494BD9e').slice(0, 18), '0x0001000003aa36a7')
})

const e = (over: Partial<Entry>): Entry =>
  ({ v: 1, kind: 'receipt', owner: '0xaa', agent: '0x01', name: 'a.b.eth', host: 'h', amount: '10', reporter: '0.0.1', at: '100', seq: 1, ...over }) as Entry

test('new owners start with the starter daily limit', () => {
  assert.deepEqual(ownerTrust([], '0xaa', false, 100_000), {
    tier: 'new', receipts: 0, firstSeen: null, spentToday: 0n,
    dailyLimit: 1_000_000n, remainingToday: 1_000_000n,
  })
})

test('owners become established only after enough receipts and age', () => {
  const entries = [e({ at: '200' }), e({ at: '100' }), e({ at: '300' })]
  assert.equal(ownerTrust(entries.slice(0, 2), '0xAA', false, 86_500).tier, 'new')
  assert.equal(ownerTrust(entries, '0xAA', false, 86_499).tier, 'new')
  const trust = ownerTrust(entries, '0xAA', false, 86_500)
  assert.equal(trust.tier, 'established')
  assert.equal(trust.receipts, 3)
  assert.equal(trust.firstSeen, 100)
  assert.equal(trust.dailyLimit, null)
  assert.equal(trust.remainingToday, null)
})

test('bans override an established owner history', () => {
  const entries = [e({}), e({}), e({})]
  const trust = ownerTrust(entries, '0xaa', true, 100_000)
  assert.equal(trust.tier, 'banned')
  assert.equal(trust.receipts, 3)
  assert.equal(trust.dailyLimit, null)
  assert.equal(trust.remainingToday, null)
})

test('trust ignores reports, other owners and untrusted receipts', () => {
  const entries = [
    e({ at: '99999', amount: '200000' }),
    e({ reporter: '0.0.2', amount: '900000' }),
    e({ reporter: '0.0.2' }),
    e({ reporter: '0.0.2' }),
    e({ owner: '0xbb' }),
    e({ kind: 'report', reason: 'spam' } as Partial<Entry>),
  ]
  const trust = ownerTrust(entries, '0xAA', false, 100_000, DEFAULT_TRUST_POLICY, ['0.0.1'])
  assert.equal(trust.tier, 'new')
  assert.equal(trust.receipts, 1)
  assert.equal(trust.firstSeen, 99_999)
  assert.equal(trust.spentToday, 200_000n)
  assert.equal(trust.remainingToday, 800_000n)
  assert.equal(ownerTrust(entries, '0xaa', false, 100_000).receipts, 4)
  assert.equal(ownerTrust(entries, '0xaa', false, 100_000, DEFAULT_TRUST_POLICY, []).receipts, 0)
})

test('starter spend counts every agent of the owner in the last day', () => {
  const entries = [
    e({ at: '99999', amount: '300000' }),
    e({ at: '99998', agent: '0x02', amount: '500000' }),
    e({ at: '13600', amount: '900000' }),
    e({ at: '13599', amount: '900000' }),
    e({ at: '99999', owner: '0xbb', amount: '900000' }),
  ]
  const policy = { ...DEFAULT_TRUST_POLICY, minReceipts: 10 }
  const trust = ownerTrust(entries, '0xaa', false, 100_000, policy)
  assert.equal(trust.spentToday, 800_000n)
  assert.equal(trust.remainingToday, 200_000n)
  assert.equal(ownerTrust(entries, '0xaa', false, 100_000, { ...policy, starterDailyTinybars: 700_000n }).remainingToday, 0n)
})

const verifyOwner = (over: Partial<Parameters<typeof verifyAgent>[0]> = {}) => {
  const owner = `0x${'aa'.repeat(32)}`
  const client = {
    getEnsAddress: async () => `0x${'01'.repeat(20)}`,
    getEnsText: async ({ key }: { key: string }) => key === KEYS.owner ? owner : key === KEYS.pq ? `${PQ_ALG}:test` : null,
    getEnsResolver: async () => null,
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === 'mandateOf') return { owner, cap: 10_000_000n, expiry: 4_000_000_000n, revoked: false, scope: '' }
      throw new Error('no resolver records')
    },
  }
  return verifyAgent({ name: 'a.b.eth', mandateAddress: `0x${'02'.repeat(20)}`, topicId: '0.0.1', entries: [], trusted: ['0.0.1'], client: client as never, ...over })
}

test('new owner can pay up to the starter limit', async () => {
  for (const amount of [undefined, 100_000n, 1_000_000n]) {
    const verdict = await verifyOwner({ trustPolicy: DEFAULT_TRUST_POLICY, amount })
    assert.equal(verdict.trust?.tier, 'new')
    assert.equal(verdict.checks.find((c) => c.id === 'trust')?.ok, true)
    assert.equal(verdict.allowed, true)
  }
})

test('new owner cannot pay more than its remaining owner-wide limit', async () => {
  const owner = `0x${'aa'.repeat(32)}`
  const at = Math.floor(Date.now() / 1000).toString()
  const verdict = await verifyOwner({
    trustPolicy: DEFAULT_TRUST_POLICY, amount: 200_001n,
    entries: [e({ owner, at, amount: '300000' }), e({ owner, at, agent: '0x02', amount: '500000' })],
  })
  assert.equal(verdict.trust?.remainingToday, 200_000n)
  assert.equal(verdict.checks.find((c) => c.id === 'trust')?.ok, false)
  assert.equal(verdict.checks.find((c) => c.id === 'trust')?.detail, '2 clean payments, 0.002 HBAR left today')
  assert.equal(verdict.allowed, false)
})

test('established owners can pay above the starter limit', async () => {
  const owner = `0x${'aa'.repeat(32)}`
  const at = (Math.floor(Date.now() / 1000) - 86400).toString()
  const verdict = await verifyOwner({ trustPolicy: DEFAULT_TRUST_POLICY, amount: 1_000_001n, entries: [e({ owner, at }), e({ owner, at }), e({ owner, at })] })
  assert.equal(verdict.trust?.tier, 'established')
  assert.equal(verdict.checks.find((c) => c.id === 'trust')?.ok, true)
  assert.equal(verdict.allowed, true)
})

test('banned owners fail the trust check even for a zero payment', async () => {
  const owner = `0x${'aa'.repeat(32)}`
  const report = (reporter: string) => e({ owner, kind: 'report', reporter, reason: 'spam' } as Partial<Entry>)
  const verdict = await verifyOwner({ trustPolicy: DEFAULT_TRUST_POLICY, amount: 0n, trusted: ['0.0.1', '0.0.2'], entries: [report('0.0.1'), report('0.0.2')] })
  assert.equal(verdict.trust?.tier, 'banned')
  assert.equal(verdict.checks.find((c) => c.id === 'trust')?.ok, false)
  assert.equal(verdict.allowed, false)
})

test('trust enforcement is opt-in while trust is always returned', async () => {
  const omitted = await verifyOwner({ amount: 1_000_001n })
  const disabled = await verifyOwner({ trustPolicy: null, amount: 1_000_001n })
  assert.equal(omitted.trust?.tier, 'new')
  assert.equal(omitted.checks.some((c) => c.id === 'trust'), false)
  assert.equal(omitted.allowed, true)
  assert.deepEqual(disabled.checks, omitted.checks)
  assert.equal(disabled.allowed, omitted.allowed)
})

test('trust is null and the required trust check fails without an owner', async () => {
  const verdict = await verifyOwner({ trustPolicy: DEFAULT_TRUST_POLICY, client: { getEnsAddress: async () => null, getEnsText: async () => null, readContract: async () => { throw new Error('no records') } } as never })
  assert.equal(verdict.trust, null)
  assert.equal(verdict.checks.find((c) => c.id === 'trust')?.ok, false)
  assert.equal(verdict.allowed, false)
})

test('spend counts only this agent since the mandate', () => {
  const r = summarize([e({}), e({ at: '50' }), e({ agent: '0x02' }), e({ owner: '0xbb' })], '0xAA', '0x01', 60)
  assert.equal(r.spent, 10n)
  assert.equal(r.receipts, 3)
})

test('ban follows the owner across wallets and needs distinct reporters', () => {
  const report = (reporter: string, agent: string) => e({ kind: 'report', reporter, agent, reason: 'chargeback' } as Partial<Entry>)
  assert.equal(summarize([report('0.0.5', '0x01'), report('0.0.5', '0x01')], '0xaa', '0x09').banned, false)
  assert.equal(summarize([report('0.0.5', '0x01'), report('0.0.6', '0x02')], '0xaa', '0x09').banned, true)
})

test('parseMessage drops junk', () => {
  const wrap = (s: string) => ({ message: Buffer.from(s).toString('base64'), payer_account_id: '0.0.7', consensus_timestamp: '123.456', sequence_number: 3 })
  assert.equal(parseMessage(wrap('not json')), null)
  assert.equal(parseMessage(wrap('{"v":1,"kind":"spam","owner":"0x"}')), null)
  assert.equal(parseMessage(wrap('{"v":1,"kind":"report","owner":"0xaa"}'))?.at, '123')
})

test('scope matches hosts and subdomains', () => {
  assert.ok(inScope([], 'any.com'))
  assert.ok(inScope(['shop.example'], 'api.shop.example'))
  assert.ok(!inScope(['shop.example'], 'evilshop.example'))
  // ports, schemes and paths do not change the host
  assert.ok(inScope(['localhost'], 'localhost:4021'))
  assert.ok(inScope(['shop.example'], 'https://api.shop.example:8443/signal?x=1'))
  assert.ok(!inScope(['shop.example'], 'https://shop.example.evil.com/'))
})

test('ML-DSA signature checks against the ENS commitment', () => {
  const { publicKey, secretKey } = pqKeys('11'.repeat(32))
  const commit = pqCommit(publicKey)
  const sig = pqSign(secretKey, 'hello')
  assert.equal(pqVerify(commit, publicKey, 'hello', sig), true)
  assert.equal(pqVerify(commit, publicKey, 'hello!', sig), false)
  assert.equal(pqVerify(pqCommit(pqKeys('22'.repeat(32)).publicKey), publicKey, 'hello', sig), false)
  assert.equal(pqVerify(null, publicKey, 'hello', sig), false)
})

test('only trusted merchants can ban an owner or spend its budget', () => {
  const report = (reporter: string) => e({ kind: 'report', reporter, reason: 'spam' } as Partial<Entry>)
  const trusted = ['0.0.5', '0.0.6']
  // two throwaway accounts write to the public topic: ignored
  assert.equal(summarize([report('0.0.66'), report('0.0.77')], '0xaa', '0x01', 0, trusted).banned, false)
  assert.equal(summarize([report('0.0.5'), report('0.0.6')], '0xaa', '0x01', 0, trusted).banned, true)
  // an explicitly empty list trusts nobody
  assert.equal(summarize([report('0.0.5'), report('0.0.6')], '0xaa', '0x01', 0, []).banned, false)
  // a forged receipt does not eat into the spending cap
  assert.equal(summarize([e({ reporter: '0.0.66', amount: '999' }), e({ reporter: '0.0.5' })], '0xaa', '0x01', 0, trusted).spent, 10n)
})

test('trusted reporter list parses env and falls back to the default', () => {
  assert.deepEqual(trustedReporters(' 0.0.5, junk ,0.0.6'), ['0.0.5', '0.0.6'])
  assert.deepEqual(trustedReporters(''), [...DEFAULT_TRUSTED_REPORTERS])
  assert.deepEqual(trustedReporters(undefined), [...DEFAULT_TRUSTED_REPORTERS])
})

test('ERC-8004 registration file round trips and names the ENS agent', () => {
  const uri = registrationFile({ name: 'shop.agentag.eth', description: 'd', endpoint: 'https://m.example', agentId: 7 })
  const file = decodeRegistration(uri) as { services: { name: string; endpoint: string }[]; registrations: { agentId: number; agentRegistry: string }[] }
  assert.ok(file.services.some((s) => s.name === 'ENS' && s.endpoint === 'shop.agentag.eth'))
  assert.equal(file.registrations[0].agentId, 7)
  assert.match(file.registrations[0].agentRegistry, /^eip155:11155111:0x8004/)
  assert.equal(decodeRegistration('https://not-data'), null)
})

test('ERC-7930 assets match the ENSIP-31 examples and round trip', () => {
  assert.equal(interopAsset({ chainId: 1, token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' }), '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')
  assert.equal(interopAsset({ chainId: 8453, token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }), '0x0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913')
  assert.equal(interopAsset({ chainId: 1, token: null }), '0x00010000010100')
  const pref = encodePaymentPreference([{ chainId: 1, token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' }, { chainId: 8453, token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, { chainId: 1, token: null }])
  assert.equal(pref, '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda0291300010000010100')
  assert.deepEqual(decodePaymentPreference(encodePaymentPreference([{ chainId: 296, token: null }])), [{ chainId: 296, token: null }])
  assert.equal(decodePaymentPreference('0x0001000001'), null) // truncated entry voids the record
  // both lengths zero is forbidden by ERC-7930, and voids the record
  assert.equal(decodePaymentPreference(`${encodePaymentPreference([{ chainId: 296, token: null }])}000100000000`), null)
  // a well-formed Solana entry is skipped, not fatal
  const solana = '00010002' + '20' + '45296998a6f8e2a784db5d9f95e18fc23f70441a1039446801089879b08c7ef0' + '00'
  assert.deepEqual(decodePaymentPreference(`${encodePaymentPreference([{ chainId: 296, token: null }])}${solana}` as `0x${string}`), [{ chainId: 296, token: null }])
})

test('ENSIP-28 consent hashes match the spec constants', () => {
  assert.equal(keccak256(toHex('Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)')), '0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d')
  assert.equal(hashDomain({ domain: consentDomain(11155111) as never, types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }] } }), '0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6')
  assert.equal(hashDomain({ domain: consentDomain(1) as never, types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }] } }), '0xefbd5fd6831eeaf1b039217878898cb25c5afb12a1789321e1e4b870d56bdab0')
})

test('ENSIP-28 records verify a real signature and reject a stranger', async () => {
  const acct = privateKeyToAccount(`0x${'42'.repeat(32)}`)
  const name = 'bot.example.eth'
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 86400)
  const sign = (a: typeof acct) => a.signTypedData({ domain: consentDomain(), types: consentTypes, primaryType: 'Consent', message: { node: namehash(name), accountChainId: 296n, account: acct.address, expiresAt } })
  for (const [signer, want] of [[acct, true], [privateKeyToAccount(`0x${'43'.repeat(32)}`), false]] as const) {
    const records = ownedAccountRecords([{ chainId: 296, account: acct.address, expiresAt, signature: await sign(signer) }])
    const fake = { readContract: async ({ args }: { args: [string, string] }) => {
      // the universal resolver returns abi.encode(bytes) of data(node, key); map key back from calldata
      const key = Object.keys(records).sort((a, b) => b.length - a.length).find((k) => args[1].includes(toHex(k).slice(2)))
      const { encodeAbiParameters } = await import('viem')
      return [encodeAbiParameters([{ type: 'bytes' }], [key ? records[key] : '0x']), '0x0']
    } }
    // an EOA: no code on its chain, so ecrecover decides
    const got = await readOwnedAccounts(fake as never, name, undefined, () => ({ getCode: async () => '0x' }) as never)
    assert.equal(got.length, 1)
    assert.equal(got[0].valid, want)
  }
})

test('ENSIP-28: a contract account is checked with ERC-1271, not ecrecover', async () => {
  const acct = privateKeyToAccount(`0x${'42'.repeat(32)}`)
  const name = 'bot.example.eth'
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 86400)
  const signature = await acct.signTypedData({ domain: consentDomain(), types: consentTypes, primaryType: 'Consent', message: { node: namehash(name), accountChainId: 296n, account: acct.address, expiresAt } })
  const records = ownedAccountRecords([{ chainId: 296, account: acct.address, expiresAt, signature }])
  const { encodeAbiParameters } = await import('viem')
  const fake = { readContract: async ({ args }: { args: [string, string] }) => {
    const key = Object.keys(records).sort((a, b) => b.length - a.length).find((k) => args[1].includes(toHex(k).slice(2)))
    return [encodeAbiParameters([{ type: 'bytes' }], [key ? records[key] : '0x']), '0x0']
  } }
  // the account has code (EIP-7702 style) and its ERC-1271 says no: a valid EOA signature must not pass
  const reader = () => ({ getCode: async () => '0xef0100', readContract: async () => '0xffffffff' }) as never
  const got = await readOwnedAccounts(fake as never, name, undefined, reader)
  assert.equal(got[0].valid, false)
  assert.match(got[0].detail, /rejected/)
})
