import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { hexToBytes as seedBytes } from '@noble/hashes/utils.js'
import { hexToBytes, keccak256, toHex, type Hex } from 'viem'

export const ALG = 'ml-dsa-87'

export function pqKeys(seedHex: string): { publicKey: Uint8Array, secretKey: Uint8Array, keyId: Hex } {
  const seed = seedBytes(seedHex.replace(/^0x/, ''))
  if (seed.length !== 32) throw new Error('Post-quantum seed must be 32 bytes')
  const { publicKey, secretKey } = ml_dsa87.keygen(seed)
  return { publicKey, secretKey, keyId: keyIdOf(publicKey) }
}

export const keyIdOf = (publicKey: Uint8Array | Hex): Hex => keccak256(publicKey)

function digestBytes(digest: Hex): Uint8Array {
  const bytes = hexToBytes(digest)
  if (bytes.length !== 32) throw new Error('Post-quantum digest must be 32 bytes')
  return bytes
}

// The contracts verify raw digest bytes with an empty context.
export const signDigest = (secretKey: Uint8Array, digest: Hex): Hex =>
  toHex(ml_dsa87.sign(digestBytes(digest), secretKey))

export function verifyDigest(publicKey: Uint8Array | Hex, digest: Hex, sig: Hex): boolean {
  try {
    return ml_dsa87.verify(hexToBytes(sig), digestBytes(digest), typeof publicKey === 'string' ? hexToBytes(publicKey) : publicKey)
  } catch {
    return false
  }
}

export const pqKeyRecord = (keyId: Hex) => `${ALG}:${keyId}`
