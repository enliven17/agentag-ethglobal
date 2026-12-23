import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { sha256 } from '@noble/hashes/sha2.js'
import * as v2 from './v2/index.ts'
import { decodeAbiParameters, encodeAbiParameters, hexToBytes, keccak256, toHex, type Hex } from 'viem'
import { ACTIONS, ALG, TAG, actionDigest, fieldsFor, keyIdOf, pqKeyRecord, pqKeys, signDigest, verifyDigest } from './v2/index.ts'

const id = `0x${'00'.repeat(31)}aa` as Hex
const otherId = `0x${'00'.repeat(31)}bb` as Hex
const target = '0x0000000000000000000000000000000000000001'
const sample = { chainId: 11155111, target, action: 'pay', signer: id, nonce: 7, fields: fieldsFor('pay', { merchantId: id, amount: 1000n }) } as const

test('v2 key IDs commit to the 2592-byte ML-DSA-87 public key', () => {
  const keys = pqKeys(`0x${'22'.repeat(32)}`)
  assert.equal(ALG, 'ml-dsa-87')
  assert.equal(keys.publicKey.length, 2592)
  assert.equal(keys.keyId, keccak256(keys.publicKey))
  assert.equal(keyIdOf(keys.publicKey), keys.keyId)
  assert.equal(keyIdOf(toHex(keys.publicKey)), keys.keyId)
  assert.equal(pqKeyRecord(keys.keyId), `ml-dsa-87:${keys.keyId}`)
  assert.deepEqual(pqKeys('22'.repeat(32)), keys)
  assert.throws(() => pqKeys('22'.repeat(31)), /32 bytes/)
  assert.throws(() => pqKeys('zz'.repeat(32)))
})

test('v2 signs raw digest bytes with empty context and rejects tampering', () => {
  const { publicKey, secretKey } = pqKeys('22'.repeat(32))
  const digest = actionDigest(sample)
  const sig = signDigest(secretKey, digest)
  assert.equal(verifyDigest(publicKey, digest, sig), true)
  assert.equal(verifyDigest(toHex(publicKey), digest, sig), true)
  assert.equal(ml_dsa87.verify(hexToBytes(sig), hexToBytes(digest), publicKey), true)
  const badSig = hexToBytes(sig)
  badSig[0] ^= 1
  assert.equal(verifyDigest(publicKey, digest, toHex(badSig)), false)
  assert.equal(verifyDigest(publicKey, keccak256(toHex('other digest')), sig), false)
  assert.equal(verifyDigest(new Uint8Array(), digest, sig), false)
  assert.equal(verifyDigest(publicKey, digest, '0x'), false)
  assert.equal(verifyDigest(publicKey, '0x01', sig), false)
  assert.throws(() => signDigest(secretKey, '0x01'), /32 bytes/)
})

test('v2 tag and actions are keccak256 hashes of their literal strings', () => {
  assert.equal(TAG, keccak256(toHex('agentag.v2')))
  assert.deepEqual(Object.keys(ACTIONS), ['enroll', 'merchant-enroll', 'approve-merchant', 'report', 'bind-agent', 'issue', 'revoke', 'withdraw-agent', 'pay', 'unbond', 'withdraw-bond', 'appeal', 'resolve', 'approve-attester', 'attest', 'open-tab', 'voucher'])
  for (const [action, hash] of Object.entries(ACTIONS)) assert.equal(hash, keccak256(toHex(action)))
})

test('v2 action digest matches the Solidity ABI envelope', () => {
  const expected = keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'bytes32' }],
    [keccak256(toHex('agentag.v2')), 11155111n, target, keccak256(toHex('pay')), id, 7n, keccak256(sample.fields)],
  ))
  assert.equal(actionDigest(sample), expected)
  assert.equal(actionDigest({ ...sample, chainId: 11155111n, nonce: 7n }), expected)
  assert.notEqual(actionDigest({ ...sample, chainId: 1 }), expected)
  assert.notEqual(actionDigest({ ...sample, target: '0x0000000000000000000000000000000000000002' }), expected)
})

test('v2 static fields match each action ABI', () => {
  assert.equal(fieldsFor('enroll'), '0x')
  assert.equal(fieldsFor('merchant-enroll', { payTo: target, hostHash: id }), encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [target, id]))
  assert.equal(fieldsFor('approve-merchant', { merchantId: id, active: true }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'bool' }], [id, true]))
  assert.equal(fieldsFor('report', { ownerId: id, reasonHash: otherId }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [id, otherId]))
  assert.equal(fieldsFor('bind-agent', { ownerId: id }), encodeAbiParameters([{ type: 'bytes32' }], [id]))
  assert.equal(fieldsFor('revoke', { agentId: id }), encodeAbiParameters([{ type: 'bytes32' }], [id]))
  assert.equal(fieldsFor('withdraw-agent', { agentId: id, to: target, amount: 1000n }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [id, target, 1000n]))
  assert.equal(sample.fields, encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }], [id, 1000n]))
})

test('v2 issue fields ABI-encode a dynamic bytes32 array', () => {
  const params = [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }, { type: 'bytes32[]' }, { type: 'address' }] as const
  for (const merchantIds of [[], [id, otherId]]) {
    const fields = fieldsFor('issue', { agentId: id, nameNode: otherId, cap: 1000n, expiry: 2000000000n, merchantIds, sessionKey: target })
    assert.equal(fields, encodeAbiParameters(params, [id, otherId, 1000n, 2000000000n, merchantIds, target]))
    assert.deepEqual(decodeAbiParameters(params, fields), [id, otherId, 1000n, 2000000000n, merchantIds, target])
  }
})

test('PRF seed is deterministic, 32 bytes, and changes with the PRF output', () => {
  assert.equal(v2.ownerSeedFromPrf(new Uint8Array(32).fill(1)), v2.ownerSeedFromPrf(new Uint8Array(32).fill(1)))
  assert.notEqual(v2.ownerSeedFromPrf(new Uint8Array(32).fill(1)), v2.ownerSeedFromPrf(new Uint8Array(32).fill(2)))
  assert.equal(hexToBytes(v2.ownerSeedFromPrf(new Uint8Array(32))).length, 32)
  assert.deepEqual(v2.PRF_SALT, sha256(new TextEncoder().encode('agentag owner key v1')))
  assert.equal(v2.ownerSeedFromPrf(new Uint8Array(32).fill(1)), '0x3f2f6fe6364763ddd453632e97b7062e4dc996dacf0a415bcc64418c6795268f')
})

test('v2 parses only supported algorithm commitments with 32-byte key IDs', () => {
  for (const alg of ['ml-dsa-87', 'ml-dsa-65']) {
    assert.deepEqual(v2.parseCommit(`${alg}:${id}`), { alg, keyId: id })
    const upperId = `0x${'AB'.repeat(32)}`
    assert.deepEqual(v2.parseCommit(`${alg}:${upperId}`), { alg, keyId: upperId })
  }
  for (const value of [null, '', 'rsa:0x00', `ml-dsa-44:${id}`, `ml-dsa-87:${id.slice(2)}`, `ml-dsa-87:${id}00`, 'ml-dsa-87:0x00', `ml-dsa-87:0x${'gg'.repeat(32)}`, `ml-dsa-87:${id}\n`]) {
    assert.equal(v2.parseCommit(value), null)
  }
})

test('v2 tab ID matches keccak256 of the ABI-encoded agent and nonce', () => {
  const nonce = 2n ** 200n + 5n
  assert.equal(v2.tabIdOf(id, nonce), keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [id, nonce])))
  assert.notEqual(v2.tabIdOf(id, nonce), v2.tabIdOf(otherId, nonce))
  assert.notEqual(v2.tabIdOf(id, nonce), v2.tabIdOf(id, nonce + 1n))
})

test('v2 new action fields match the signed-message table', () => {
  assert.equal(fieldsFor('unbond'), '0x')
  assert.equal(fieldsFor('appeal'), '0x')
  assert.equal(fieldsFor('withdraw-bond', { to: target }), encodeAbiParameters([{ type: 'address' }], [target]))
  for (const active of [false, true]) {
    assert.equal(fieldsFor('resolve', { ownerId: id, upheld: active }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'bool' }], [id, active]))
    assert.equal(fieldsFor('approve-attester', { attesterId: otherId, active }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'bool' }], [otherId, active]))
  }
  assert.equal(fieldsFor('attest', { ownerId: id, nullifier: otherId }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [id, otherId]))
  assert.equal(fieldsFor('open-tab', { merchantId: id, amount: 1000n, expiry: 2000000000n }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }], [id, 1000n, 2000000000n]))
  assert.equal(fieldsFor('voucher', { tabId: otherId, cumulative: 100n }), encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }], [otherId, 100n]))
})

test('v2 tab digests match hand-built Solidity ABI envelopes', () => {
  const cases = [
    { action: 'open-tab', nonce: 7n, fields: fieldsFor('open-tab', { merchantId: otherId, amount: 1000n, expiry: 2000000000n }), encoded: encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }], [otherId, 1000n, 2000000000n]) },
    { action: 'voucher', nonce: 0n, fields: fieldsFor('voucher', { tabId: otherId, cumulative: 100n }), encoded: encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }], [otherId, 100n]) },
  ] as const
  for (const { action, nonce, fields, encoded } of cases) {
    const expected = keccak256(encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'bytes32' }],
      [keccak256(toHex('agentag.v2')), 11155111n, target, keccak256(toHex(action)), id, nonce, keccak256(encoded)],
    ))
    assert.equal(actionDigest({ chainId: 11155111, target, action, signer: id, nonce, fields }), expected)
  }
})
