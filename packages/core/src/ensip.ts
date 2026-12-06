import { createPublicClient, http, decodeAbiParameters, hashTypedData, encodeAbiParameters, encodeFunctionData, hexToBytes, keccak256, namehash, parseAbi, recoverTypedDataAddress, toHex, bytesToHex, type Address, type Hex, type PublicClient } from 'viem'
import { chain, UNIVERSAL_RESOLVER } from './config.ts'

// ENSIP-24 data records, ENSIP-31 payment preferences, ENSIP-28 name owned accounts, and the
// ENSv2 resolver roles an owner delegates to its agent.

export const HEDERA_TESTNET = 296

const urAbi = parseAbi(['function resolve(bytes name, bytes data) view returns (bytes, address)', 'function findResolver(bytes name) view returns (address, bytes32, uint256)'])
const dataAbi = parseAbi(['function data(bytes32 node, string key) view returns (bytes)'])
export const resolverRolesAbi = parseAbi([
  'function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)',
  'function grantSetterRoles(bytes setter, address account)',
  'function setData(bytes name, string key, bytes value)',
  'function setText(bytes name, string key, string value)',
])
export const ROLE_SET_TEXT = 1n << 4n
export const ROLE_SET_DATA = 1n << 24n

// DNS wire format, what v2 resolvers and the universal resolver key names by
export function dnsName(name: string): Hex {
  const parts = name.split('.').flatMap((l) => {
    const b = new TextEncoder().encode(l)
    return [b.length, ...b]
  })
  return bytesToHex(new Uint8Array([...parts, 0]))
}

export async function readData(client: PublicClient, name: string, key: string): Promise<Hex | null> {
  try {
    const call = encodeFunctionData({ abi: dataAbi, functionName: 'data', args: [namehash(name), key] })
    const [result] = await client.readContract({ address: UNIVERSAL_RESOLVER, abi: urAbi, functionName: 'resolve', args: [dnsName(name), call] })
    const [value] = decodeAbiParameters([{ type: 'bytes' }], result)
    return value === '0x' ? null : value
  } catch {
    return null
  }
}

export async function resolverOf(client: PublicClient, name: string): Promise<Address | null> {
  try {
    const [r] = await client.readContract({ address: UNIVERSAL_RESOLVER, abi: urAbi, functionName: 'findResolver', args: [dnsName(name)] })
    return r
  } catch {
    return null
  }
}

// ---- ERC-7930 and ENSIP-31 ----

export type Asset = { chainId: number; token: Address | null } // token null: the chain's native asset

// ERC-7930 v1 interoperable address, EIP-155 chain type; no token means a chain identifier (native asset)
export function interopAsset(a: Asset): Hex {
  const cid = a.chainId.toString(16)
  const ref = cid.length % 2 ? `0${cid}` : cid
  const len = (ref.length / 2).toString(16).padStart(2, '0')
  return `0x00010000${len}${ref}${a.token ? `14${a.token.slice(2).toLowerCase()}` : '00'}`
}

export const encodePaymentPreference = (assets: Asset[]): Hex => (`0x${assets.map((a) => interopAsset(a).slice(2)).join('')}`) as Hex

// The whole record or nothing: a malformed entry voids it (ENSIP-31). Well-formed entries for
// other chain namespaces (Solana and so on) are skipped, not treated as malformed.
export function decodePaymentPreference(value: Hex | null): Asset[] | null {
  if (!value) return null
  const b = hexToBytes(value)
  const out: Asset[] = []
  let i = 0
  while (i < b.length) {
    if (i + 5 > b.length || b[i] !== 0 || b[i + 1] !== 1) return null // version 1 only
    const evm = b[i + 2] === 0 && b[i + 3] === 0 // chain type 0x0000: EIP-155
    const refLen = b[i + 4]
    if (i + 5 + refLen + 1 > b.length) return null
    const addrLen = b[i + 5 + refLen]
    const start = i + 6 + refLen
    if (start + addrLen > b.length) return null
    if (refLen === 0 && addrLen === 0) return null // ERC-7930 forbids both empty
    if (evm) {
      if (refLen === 0 || (addrLen !== 0 && addrLen !== 20)) return null
      out.push({ chainId: Number(BigInt(bytesToHex(b.slice(i + 5, i + 5 + refLen)))), token: addrLen ? (bytesToHex(b.slice(start, start + addrLen)) as Address) : null })
    }
    i = start + addrLen
  }
  return out
}

const CHAINS: Record<number, string> = { 1: 'Ethereum', 11155111: 'Sepolia', 296: 'Hedera testnet', 295: 'Hedera', 8453: 'Base' }
export const assetLabel = (a: Asset) => `${a.token ? `token ${a.token.slice(0, 6)}…${a.token.slice(-4)}` : a.chainId === 296 || a.chainId === 295 ? 'HBAR' : 'native'} on ${CHAINS[a.chainId] ?? `chain ${a.chainId}`}`

// ---- ENSIP-28 name owned accounts ----

export const consentTypes = { Consent: [{ name: 'node', type: 'bytes32' }, { name: 'accountChainId', type: 'uint256' }, { name: 'account', type: 'address' }, { name: 'expiresAt', type: 'uint256' }] } as const
export const consentDomain = (chainId: number = chain.id) => ({ name: 'ENS Name Owned Accounts', version: '1', chainId })

export const accountsKey = (chainId: number) => `accounts[${chainId}]`
export const proofKey = (chainId: number, account: Address) => `accounts[${chainId}][${account.toLowerCase()}]`

// the records an owner writes once the account has signed its consent
export function ownedAccountRecords(entries: { chainId: number; account: Address; expiresAt: bigint; signature: Hex }[]): Record<string, Hex> {
  const chains = [...new Set(entries.map((e) => e.chainId))]
  const records: Record<string, Hex> = { 'accounts-chains': encodeAbiParameters(chains.map(() => ({ type: 'uint256' })), chains.map(BigInt)) }
  for (const c of chains) {
    const mine = entries.filter((e) => e.chainId === c)
    records[accountsKey(c)] = encodeAbiParameters(mine.map(() => ({ type: 'address' })), mine.map((e) => e.account))
    for (const e of mine) records[proofKey(c, e.account)] = encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [e.expiresAt, e.signature])
  }
  return records
}

export type OwnedAccount = { chainId: number; account: Address; valid: boolean; detail: string }

// RPCs for the chains whose accounts we can inspect; an account on any other chain stays unverified
const ACCOUNT_RPC: Record<number, string> = { 296: 'https://testnet.hashio.io/api', 11155111: 'https://ethereum-sepolia-rpc.publicnode.com' }
const erc1271Abi = parseAbi(['function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)'])

// ENSIP-28 order: an account with code answers ERC-1271 on its own chain; only a codeless one is checked by ecrecover
export type ChainReader = (chainId: number) => PublicClient | null
export const defaultChainReader: ChainReader = (chainId) => (ACCOUNT_RPC[chainId] ? (createPublicClient({ transport: http(ACCOUNT_RPC[chainId]) }) as PublicClient) : null)

async function consentValid(chainId: number, account: Address, message: { node: Hex; accountChainId: bigint; account: Address; expiresAt: bigint }, signature: Hex, reader: ChainReader): Promise<{ valid: boolean; why?: string }> {
  const remote = reader(chainId)
  if (!remote) return { valid: false, why: `cannot inspect accounts on chain ${chainId}` }
  // viem gives undefined for an account without code; a failed call is null
  const code = await remote.getCode({ address: account }).then((c) => c ?? '0x').catch(() => null)
  if (code === null) return { valid: false, why: `chain ${chainId} unreachable` }
  const typed = { domain: consentDomain(), types: consentTypes, primaryType: 'Consent', message } as const
  if (code && code !== '0x') {
    const magic = await remote.readContract({ address: account, abi: erc1271Abi, functionName: 'isValidSignature', args: [hashTypedData(typed), signature] }).catch(() => null)
    return magic === '0x1626ba7e' ? { valid: true } : { valid: false, why: 'contract account rejected the consent' }
  }
  const signer = await recoverTypedDataAddress({ ...typed, signature })
  return signer.toLowerCase() === account.toLowerCase() ? { valid: true } : { valid: false, why: 'signature is not from this account' }
}

const words = (v: Hex) => Array.from({ length: (v.length - 2) / 64 }, (_, i) => `0x${v.slice(2 + i * 64, 2 + (i + 1) * 64)}` as Hex)

// Reads every listed account and checks its consent on the account's own chain.
export async function readOwnedAccounts(client: PublicClient, name: string, now = Math.floor(Date.now() / 1000), reader: ChainReader = defaultChainReader): Promise<OwnedAccount[]> {
  const chainsRaw = await readData(client, name, 'accounts-chains')
  if (!chainsRaw) return []
  const node = namehash(name)
  const out: OwnedAccount[] = []
  for (const w of words(chainsRaw)) {
    const chainId = Number(BigInt(w))
    const list = await readData(client, name, accountsKey(chainId))
    if (!list) continue
    for (const aw of words(list)) {
      const account = `0x${aw.slice(-40)}` as Address
      const proof = await readData(client, name, proofKey(chainId, account))
      let valid = false
      let detail = 'no consent record'
      if (proof) {
        try {
          const [expiresAt, signature] = decodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], proof)
          if (expiresAt === 0n || signature === '0x') detail = 'empty consent'
          else if (BigInt(now) >= expiresAt) detail = 'consent expired'
          else if (expiresAt > BigInt(now + 2 * 366 * 86400)) detail = 'consent runs past two years'
          else {
            const r = await consentValid(chainId, account, { node, accountChainId: BigInt(chainId), account, expiresAt }, signature, reader)
            valid = r.valid
            detail = valid ? `signed until ${new Date(Number(expiresAt) * 1000).toISOString().slice(0, 10)}` : r.why!
          }
        } catch {
          detail = 'malformed consent'
        }
      }
      out.push({ chainId, account, valid, detail })
    }
  }
  return out
}

// ---- delegated record rights (ENSv2 Enhanced Access Control on the name's resolver) ----

export const keyResource = (key: string) => BigInt(keccak256(toHex(key)))

export async function delegatedTextKeys(client: PublicClient, resolver: Address, account: Address, keys: string[]): Promise<string[]> {
  const allowed = await Promise.all(
    keys.map((k) => client.readContract({ address: resolver, abi: resolverRolesAbi, functionName: 'hasRoles', args: [keyResource(k), ROLE_SET_TEXT, account] }).catch(() => false)),
  )
  return keys.filter((_, i) => allowed[i])
}
