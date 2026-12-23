import type { Chain } from 'viem'
import { sepolia } from 'viem/chains'

export const chain: Chain = sepolia
// ENSv2 UniversalResolverV2 on Sepolia; the long-lived 0xeEeE proxy still fronts v1 there, so v2 names need this one
export const UNIVERSAL_RESOLVER = '0x5d25c1d6acbb71b7a28aa7899618a3412a8303e3' as const
// ERC-8004 IdentityRegistry, same address on Sepolia and Hedera testnet
export const IDENTITY_REGISTRY = '0x8004A818BFB912233c491871b3d84c89A494BD9e' as const
export const MIRROR_NODE = 'https://testnet.mirrornode.hedera.com'

// text record keys
export const KEYS = {
  context: 'agent-context',
  web: 'agent-endpoint[web]',
  mcp: 'agent-endpoint[mcp]',
  // set on the parent name (melis.eth): the passkey owner id that speaks for this name
  owner: 'agent-owner',
  mandate: 'agent-mandate',
  // on the agent name: commitment to its post-quantum signing key, e.g. ml-dsa-65:<sha3-256>
  pq: 'agent-pq-key',
  // on the agent name: its ERC-8004 agent id, so a verifier knows which ENSIP-25 record to read
  erc8004: 'agent-erc8004-id',
  // on the agent name: a status line the agent itself keeps up to date, by delegated right
  status: 'agent-status',
} as const

// ERC-7930 interop address for a 20-byte EVM address on chain `id`
export function interop(chainId: number, address: string) {
  const cid = chainId.toString(16)
  const ref = cid.length % 2 ? `0${cid}` : cid
  const len = (ref.length / 2).toString(16).padStart(2, '0')
  return `0x00010000${len}${ref}14${address.slice(2).toLowerCase()}`
}

export const registrationKey = (chainId: number, registry: string, agentId: string | number) =>
  `agent-registration[${interop(chainId, registry)}][${agentId}]`
