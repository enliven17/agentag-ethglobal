import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import { bytesToHex, hexToBytes, type Hex } from 'viem'

// A software stand-in for a device passkey, used only to give the scripted demo agent an owner.
// It produces the same WebAuthn assertion shape a browser does, so the contract cannot tell them apart.

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest()
const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url')

export type SoftKey = { d: string; qx: Hex; qy: Hex }

export function newSoftKey(): SoftKey {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
  return { d: jwk.d!, qx: bytesToHex(Buffer.from(jwk.x!, 'base64url')), qy: bytesToHex(Buffer.from(jwk.y!, 'base64url')) }
}

// stored in .env as "d.qx.qy"
export const encodeSoftKey = (k: SoftKey) => `${k.d}.${k.qx}.${k.qy}`
export function decodeSoftKey(v: string): SoftKey {
  const [d, qx, qy] = v.split('.')
  return { d, qx: qx as Hex, qy: qy as Hex }
}

export function signDigest(key: SoftKey, digest: Hex, origin = 'http://localhost:3000') {
  const clientDataJSON = `{"type":"webauthn.get","challenge":"${b64url(hexToBytes(digest))}","origin":"${origin}","crossOrigin":false}`
  const rpId = new URL(origin).hostname
  // rpIdHash, flags user-present + user-verified, sign count 1
  const authenticatorData = Buffer.concat([sha256(rpId), Buffer.from([0x05]), Buffer.from([0, 0, 0, 1])])
  const pk = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: key.d, x: b64url(hexToBytes(key.qx)), y: b64url(hexToBytes(key.qy)) }, format: 'jwk' })
  const sig = sign('sha256', Buffer.concat([authenticatorData, sha256(clientDataJSON)]), { key: pk, dsaEncoding: 'ieee-p1363' })
  const r = BigInt(bytesToHex(sig.subarray(0, 32)))
  let s = BigInt(bytesToHex(sig.subarray(32)))
  if (s > N / 2n) s = N - s // the verifier rejects high-s signatures
  const word = (v: bigint) => `0x${v.toString(16).padStart(64, '0')}` as Hex
  return {
    r: word(r),
    s: word(s),
    challengeIndex: BigInt(clientDataJSON.indexOf('"challenge":')),
    typeIndex: BigInt(clientDataJSON.indexOf('"type":')),
    authenticatorData: bytesToHex(authenticatorData),
    clientDataJSON,
  }
}
