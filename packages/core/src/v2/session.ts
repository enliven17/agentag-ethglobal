// The session key: a secp256k1 key the owner names in the mandate, for the frequent, small signatures
// (tabs and vouchers). It is cheap to check on-chain, and all it can do is pay merchants on the mandate
// within its cap. The agent derives it from its own ML-DSA seed, so there is one secret to keep.
import { sha256 } from '@noble/hashes/sha2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hexToBytes, recoverAddress, toHex, type Address, type Hex } from 'viem'
import { privateKeyToAccount, sign } from 'viem/accounts'

export type SessionKey = { address: Address; sign: (digest: Hex) => Promise<Hex> }

// a new `index` gives an unrelated key; the owner puts it to use by issuing the mandate again
export function sessionKeyOf(pqSeed: string, index = 0): SessionKey {
  const seed = hexToBytes(`0x${pqSeed.replace(/^0x/, '')}`)
  const privateKey = toHex(hkdf(sha256, seed, new TextEncoder().encode('agentag/session-key/v1'), new TextEncoder().encode(String(index)), 32))
  return { address: privateKeyToAccount(privateKey).address, sign: (hash) => sign({ hash, privateKey, to: 'hex' }) }
}

// the vault accepts only the low-s form of a 65-byte signature, so anything else is worthless to a merchant
const HALF_ORDER = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n

export async function verifySession(address: Address, digest: Hex, sig: Hex): Promise<boolean> {
  if (!/^0x[0-9a-f]{128}(1b|1c)$/i.test(sig) || BigInt(`0x${sig.slice(66, 130)}`) > HALF_ORDER) return false
  return recoverAddress({ hash: digest, signature: sig }).then((a) => a.toLowerCase() === address.toLowerCase(), () => false)
}
