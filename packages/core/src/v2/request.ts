// What a v2 agent signs on every request: the same message as v1, hashed so ML-DSA signs 32 bytes.
// No secp256k1 signature rides along; the ML-DSA-87 public key does, checked against ENS's commitment.
// Both travel in the request body, not in headers.
import { keccak256, toBytes, type Hex } from 'viem'
import { agentMessage } from '../verify.ts'
import { keyIdOf, signDigest, verifyDigest } from './pq.ts'

export const MAX_SKEW = 300

export const requestDigest = (name: string, method: string, path: string, ts: string | number): Hex =>
  keccak256(toBytes(agentMessage(name, method, path, ts)))

const b64 = (h: Hex) => Buffer.from(h.slice(2), 'hex').toString('base64')
const unb64 = (s: string) => `0x${Buffer.from(s, 'base64').toString('hex')}` as Hex

export type SignedRequest = { name: string; ts: string; sig: string; key: string }

// sent in the request body: a 4.6 KB signature and a 2.6 KB key don't fit in HTTP headers
export function signRequest(keys: { publicKey: Uint8Array; secretKey: Uint8Array }, name: string, method: string, path: string, ts = Math.floor(Date.now() / 1000)): SignedRequest {
  const sig = signDigest(keys.secretKey, requestDigest(name, method, path, ts))
  return { name, ts: String(ts), sig: b64(sig), key: Buffer.from(keys.publicKey).toString('base64') }
}

// keyId is the agent's id from ENS; the presented key must hash to it before its signature counts
export function checkRequest(h: { name?: string; ts?: string; sig?: string; key?: string }, method: string, path: string, keyId: Hex | null, now = Math.floor(Date.now() / 1000)) {
  if (!h.name || !h.ts || !h.sig || !h.key) return { ok: false, status: 401, error: 'missing agent headers' }
  if (!/^\d+$/.test(h.ts) || Math.abs(now - Number(h.ts)) > MAX_SKEW) return { ok: false, status: 401, error: 'stale or bad timestamp' }
  const key = unb64(h.key)
  if (!keyId || keyIdOf(key).toLowerCase() !== keyId.toLowerCase()) return { ok: false, status: 403, error: 'post-quantum key does not match the ENS commitment' }
  if (!verifyDigest(key, requestDigest(h.name, method, path, h.ts), unb64(h.sig))) return { ok: false, status: 403, error: 'bad ML-DSA-87 signature' }
  return { ok: true, status: 200, error: null }
}
