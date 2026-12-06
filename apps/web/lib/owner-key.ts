import { v2 } from '@agentag/core'
import { hexToBytes, type Hex } from 'viem'
import type { Passkey } from './passkey.ts'

export class PrfUnsupported extends Error {
  constructor() {
    super('This passkey provider can\'t derive a post-quantum key (it doesn\'t support the WebAuthn PRF extension). Try a different passkey provider.')
  }
}

export class WrongPasskey extends Error {
  constructor() {
    super('This passkey doesn\'t match the owner of this agent.')
  }
}

export async function deriveOwnerKey(passkey: Passkey, expectedOwnerId?: Hex): Promise<{
  ownerId: Hex
  publicKey: Uint8Array
  sign: (digest: Hex) => Uint8Array
}> {
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(passkey.id.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: new Uint8Array(v2.PRF_SALT) } } },
    },
  }) as PublicKeyCredential | null
  const first = credential?.getClientExtensionResults().prf?.results?.first
  if (!first) throw new PrfUnsupported()
  const prf = ArrayBuffer.isView(first)
    ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength)
    : new Uint8Array(first)
  const { publicKey, secretKey, keyId: ownerId } = v2.pqKeys(v2.ownerSeedFromPrf(prf))
  if (expectedOwnerId !== undefined && ownerId !== expectedOwnerId) throw new WrongPasskey()

  // Keep signing authority inside this closure.
  return { ownerId, publicKey, sign: (digest) => hexToBytes(v2.signDigest(secretKey, digest)) }
}
