import { bytesToHex, hexToBytes, type Hex } from 'viem'

export type Passkey = { id: string; label: string; qx: Hex; qy: Hex }
export type WebAuthnAuth = { r: Hex; s: Hex; challengeIndex: string; typeIndex: string; authenticatorData: Hex; clientDataJSON: string }

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n
const KEY = 'agentag.passkey'

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export const loadPasskey = (): Passkey | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}
export const forgetPasskey = () => localStorage.removeItem(KEY)

export async function createPasskey(label: string): Promise<Passkey> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'agentag' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: label, displayName: label },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ES256, P-256
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      extensions: { prf: {} },
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new Error('Passkey creation was cancelled')
  const spki = (cred.response as AuthenticatorAttestationResponse).getPublicKey()
  if (!spki) throw new Error('This browser did not return a public key')
  const raw = new Uint8Array(spki).slice(-64) // uncompressed point x || y ends the SPKI
  const key: Passkey = { id: b64url(cred.rawId), label, qx: bytesToHex(raw.slice(0, 32)), qy: bytesToHex(raw.slice(32)) }
  localStorage.setItem(KEY, JSON.stringify(key))
  return key
}

function derToRS(der: Uint8Array): [bigint, bigint] {
  let i = 2
  const read = () => {
    if (der[i] !== 0x02) throw new Error('Unexpected signature encoding')
    const len = der[i + 1]
    const v = BigInt(bytesToHex(der.slice(i + 2, i + 2 + len)))
    i += 2 + len
    return v
  }
  return [read(), read()]
}

// Signs a 32-byte digest; the contract checks it as the WebAuthn challenge
export async function signDigest(key: Passkey, digest: Hex): Promise<WebAuthnAuth> {
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: new Uint8Array(hexToBytes(digest)),
      allowCredentials: [{ type: 'public-key', id: fromB64url(key.id) }],
      userVerification: 'required',
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new Error('Signing was cancelled')
  const res = cred.response as AuthenticatorAssertionResponse
  const clientDataJSON = new TextDecoder().decode(res.clientDataJSON)
  let [r, s] = derToRS(new Uint8Array(res.signature))
  if (s > N / 2n) s = N - s
  const pad = (v: bigint) => `0x${v.toString(16).padStart(64, '0')}` as Hex
  return {
    r: pad(r),
    s: pad(s),
    challengeIndex: String(clientDataJSON.indexOf('"challenge":')),
    typeIndex: String(clientDataJSON.indexOf('"type":')),
    authenticatorData: bytesToHex(new Uint8Array(res.authenticatorData)),
    clientDataJSON,
  }
}
