import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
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
  assert.deepEqual(Object.keys(ACTIONS), ['enroll', 'merchant-enroll', 'approve-merchant', 'report', 'bind-agent', 'issue', 'revoke', 'withdraw-agent', 'pay'])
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
  const params = [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }, { type: 'bytes32[]' }] as const
  for (const merchantIds of [[], [id, otherId]]) {
    const fields = fieldsFor('issue', { agentId: id, nameNode: otherId, cap: 1000n, expiry: 2000000000n, merchantIds })
    assert.equal(fields, encodeAbiParameters(params, [id, otherId, 1000n, 2000000000n, merchantIds]))
    assert.deepEqual(decodeAbiParameters(params, fields), [id, otherId, 1000n, 2000000000n, merchantIds])
  }
})
