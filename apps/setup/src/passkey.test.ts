import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { hexToBytes } from 'viem'
import { decodeSoftKey, encodeSoftKey, newSoftKey, signDigest } from './passkey.ts'

test('soft passkey makes a verifiable low-s WebAuthn assertion', () => {
  const key = decodeSoftKey(encodeSoftKey(newSoftKey()))
  const digest = `0x${'ab'.repeat(32)}` as const
  const a = signDigest(key, digest)
  const client = JSON.parse(a.clientDataJSON)
  assert.equal(client.type, 'webauthn.get')
  assert.equal(Buffer.from(client.challenge, 'base64url').toString('hex'), 'ab'.repeat(32))
  assert.equal(a.challengeIndex, 23n)
  assert.equal(a.typeIndex, 1n)
  assert.ok(BigInt(a.s) <= 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n / 2n)
  const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: Buffer.from(hexToBytes(key.qx)).toString('base64url'), y: Buffer.from(hexToBytes(key.qy)).toString('base64url') }, format: 'jwk' })
  const msg = Buffer.concat([hexToBytes(a.authenticatorData), createHash('sha256').update(a.clientDataJSON).digest()])
  const sig = Buffer.concat([hexToBytes(a.r), hexToBytes(a.s)])
  assert.ok(verify('sha256', msg, { key: pub, dsaEncoding: 'ieee-p1363' }, sig))
})
