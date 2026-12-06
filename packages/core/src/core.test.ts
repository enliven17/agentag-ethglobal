import { test } from 'node:test'
import assert from 'node:assert/strict'
import { interop, registrationKey } from './config.ts'
import { summarize, parseMessage, trustedReporters, DEFAULT_TRUSTED_REPORTERS, type Entry } from './reputation.ts'
import { inScope } from './verify.ts'
import { decodeRegistration, registrationFile } from './identity.ts'
import { pqCommit, pqKeys, pqSign, pqVerify } from './pq.ts'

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
