import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js'
import { sha3_256 } from '@noble/hashes/sha3.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'

// Post-quantum half of the agent's hybrid signature, after the NSA's Dec 2026 PQC advisory.
// ML-DSA-65 (FIPS 204). The 1952 byte public key travels with each request; ENS only holds its
// SHA3-256 commitment, prefixed with the algorithm so a later scheme can replace it.
export const PQ_ALG = 'ml-dsa-65'
const CONTEXT = new TextEncoder().encode('agentag')

export function pqKeys(seedHex: string) {
  const seed = hexToBytes(seedHex.replace(/^0x/, ''))
  if (seed.length !== 32) throw new Error('Post-quantum seed must be 32 bytes')
  return ml_dsa65.keygen(seed)
}

export const pqCommit = (publicKey: Uint8Array) => `${PQ_ALG}:${bytesToHex(sha3_256(publicKey))}`

export const pqSign = (secretKey: Uint8Array, message: string) =>
  ml_dsa65.sign(new TextEncoder().encode(message), secretKey, { context: CONTEXT })

// True only if the key matches the commitment published on ENS and the signature checks out
export function pqVerify(commitment: string | null, publicKey: Uint8Array, message: string, signature: Uint8Array) {
  if (!commitment || commitment.toLowerCase() !== pqCommit(publicKey)) return false
  try {
    return ml_dsa65.verify(signature, new TextEncoder().encode(message), publicKey, { context: CONTEXT })
  } catch {
    return false
  }
}
