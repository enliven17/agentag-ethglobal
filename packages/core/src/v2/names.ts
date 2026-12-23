// An agent is named by an ENS name, or by its entry in the ERC-8004 identity registry on any chain we
// know, written eip155:<chain id>:<agent id>. Either way the name only points at a key, a vault and an
// owner. What makes it true is the mandate in the vault, which the owner signed for that exact name.
import { fromHex, keccak256, namehash, parseAbi, toHex, type Hex, type PublicClient } from 'viem'
import { normalize } from 'viem/ens'
import { IDENTITY_REGISTRY, KEYS, UNIVERSAL_RESOLVER } from '../config.ts'
import { NETWORKS } from './networks.ts'

export const V2_KEYS = {
  vault: 'agent-vault', // eip155:<chainId>:<vault address>
  // the owner binding on the agent name itself, for agents whose parent already speaks for a v1 owner
  ownerV2: 'agent-owner-v2',
} as const
// the same facts as ERC-8004 metadata, UTF-8 text
export const METADATA = { key: 'agentag-key', vault: 'agentag-vault', owner: 'agentag-owner' } as const
export const metadataAbi = parseAbi([
  'function getMetadata(uint256 agentId, string metadataKey) view returns (bytes)',
  'function setMetadata(uint256 agentId, string metadataKey, bytes metadataValue)',
])

const REGISTERED = /^eip155:(\d{1,10}):(\d{1,30})$/
export const registeredName = (chainId: number, agentId: bigint | number) => `eip155:${chainId}:${agentId}`
export const parseRegistered = (name: string) => {
  const m = REGISTERED.exec(name)
  return m && NETWORKS[Number(m[1])] ? { chainId: Number(m[1]), agentId: BigInt(m[2]) } : null
}
export const isAgentName = (name: string) => !!parseRegistered(name) || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(name)

// what the owner signs into the mandate as nameNode
export const nodeOf = (name: string): Hex => (parseRegistered(name) ? keccak256(toHex(name)) : namehash(normalize(name)))

export type AgentRecords = { name: string; parent: string; commit: string | null; vault: string | null; owners: string[]; context: string | null }

export async function readAgent(name: string, ens: PublicClient, onChain: (chainId: number) => PublicClient): Promise<AgentRecords> {
  const reg = parseRegistered(name)
  if (reg) {
    const pub = onChain(reg.chainId)
    const read = (key: string) => pub.readContract({ address: IDENTITY_REGISTRY, abi: metadataAbi, functionName: 'getMetadata', args: [reg.agentId, key] }).then((v) => (v === '0x' ? null : fromHex(v, 'string')), () => null)
    const [commit, vault, owner] = await Promise.all([read(METADATA.key), read(METADATA.vault), read(METADATA.owner)])
    return { name, parent: `ERC-8004 on ${NETWORKS[reg.chainId].name}`, commit, vault, owners: owner ? [owner] : [], context: null }
  }
  const n = normalize(name)
  const parent = n.split('.').slice(1).join('.')
  const text = (of: string, key: string) => ens.getEnsText({ name: of, key, universalResolverAddress: UNIVERSAL_RESOLVER }).catch(() => null)
  const [commit, vault, parentOwner, ownOwner, context] = await Promise.all([text(n, KEYS.pq), text(n, V2_KEYS.vault), text(parent, KEYS.owner), text(n, V2_KEYS.ownerV2), text(n, KEYS.context)])
  return { name: n, parent, commit, vault, owners: [parentOwner, ownOwner].filter((o): o is string => !!o), context }
}
