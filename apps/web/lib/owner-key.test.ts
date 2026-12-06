import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { v2 } from '@agentag/core'
import { keccak256, toHex } from 'viem'
import { deriveOwnerKey, PrfUnsupported, WrongPasskey } from './owner-key.ts'
import type { Passkey } from './passkey.ts'

const passkey: Passkey = { id: '_-4', label: 'Owner', qx: '0x01', qy: '0x02' }
const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

afterEach(() => {
  if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
  else Reflect.deleteProperty(globalThis, 'navigator')
})

function stubPrf(first?: BufferSource) {
  const calls: CredentialRequestOptions[] = []
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      credentials: {
        get: async (options: CredentialRequestOptions) => {
          calls.push(options)
          return { getClientExtensionResults: () => first ? { prf: { results: { first } } } : {} } as PublicKeyCredential
        },
      },
    },
  })
  return calls
}

test('derives the same owner id twice from the same PRF output', async () => {
  const prf = new Uint8Array(32).fill(1)
  const calls = stubPrf(prf.buffer)
  const first = await deriveOwnerKey(passkey)
  const second = await deriveOwnerKey(passkey, first.ownerId)
  assert.equal(first.ownerId, second.ownerId)
  assert.equal(first.ownerId, v2.pqKeys(v2.ownerSeedFromPrf(prf)).keyId)
  assert.deepEqual(first.publicKey, second.publicKey)
  assert.deepEqual(Object.keys(first).sort(), ['ownerId', 'publicKey', 'sign'])
  const digest = keccak256(toHex('owner action'))
  const sig = first.sign(digest)
  assert.ok(sig instanceof Uint8Array)
  assert.equal(v2.verifyDigest(first.publicKey, digest, toHex(sig)), true)
  for (const call of calls) {
    assert.deepEqual(call.publicKey?.allowCredentials, [{ type: 'public-key', id: new Uint8Array([255, 238]) }])
    assert.equal(call.publicKey?.userVerification, 'required')
    assert.deepEqual(call.publicKey?.extensions?.prf?.eval?.first, v2.PRF_SALT)
    assert.equal((call.publicKey?.challenge as Uint8Array).length, 32)
  }
})

test('throws PrfUnsupported when the authenticator returns no PRF result', async () => {
  stubPrf()
  await assert.rejects(deriveOwnerKey(passkey), {
    constructor: PrfUnsupported,
    message: 'This passkey provider can\'t derive a post-quantum key (it doesn\'t support the WebAuthn PRF extension). Try a different passkey provider.',
  })
})

test('refuses a derived key that does not match the enrolled owner', async () => {
  stubPrf(new Uint8Array(32).fill(1))
  let signExposed = false
  await assert.rejects(deriveOwnerKey(passkey, `0x${'ff'.repeat(32)}`).then((key) => {
    signExposed = typeof key.sign === 'function'
  }), {
    constructor: WrongPasskey,
    message: 'This passkey doesn\'t match the owner of this agent.',
  })
  assert.equal(signExposed, false)
})
