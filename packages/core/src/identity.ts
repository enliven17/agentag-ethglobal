import type { PublicClient } from 'viem'
import { chain, IDENTITY_REGISTRY, registrationKey } from './config.ts'

// ERC-8004 IdentityRegistry: each agent is an ERC-721 token whose tokenURI is its registration file
export const identityAbi = [
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'agentURI', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }] },
  { type: 'function', name: 'setAgentURI', stateMutability: 'nonpayable', inputs: [{ name: 'agentId', type: 'uint256' }, { name: 'newURI', type: 'string' }], outputs: [] },
  { type: 'function', name: 'tokenURI', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ name: '', type: 'string' }] },
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ name: '', type: 'address' }] },
  { type: 'event', name: 'Transfer', anonymous: false, inputs: [{ name: 'from', type: 'address', indexed: true }, { name: 'to', type: 'address', indexed: true }, { name: 'tokenId', type: 'uint256', indexed: true }] },
] as const

export const REGISTRY_CAIP10 = `eip155:${chain.id}:${IDENTITY_REGISTRY}`

// The ERC-8004 registration file, stored on chain as a data: URI so nothing depends on a web host
export function registrationFile(input: { name: string; description: string; endpoint?: string; agentId?: bigint | number }) {
  const file = {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: input.name,
    description: input.description,
    services: [{ name: 'ENS', endpoint: input.name }, ...(input.endpoint ? [{ name: 'web', endpoint: input.endpoint }] : [])],
    registrations: input.agentId === undefined ? [] : [{ agentId: Number(input.agentId), agentRegistry: REGISTRY_CAIP10 }],
    supportedTrust: ['reputation'],
  }
  return `data:application/json;base64,${Buffer.from(JSON.stringify(file)).toString('base64')}`
}

export function decodeRegistration(uri: string): { services?: { name: string; endpoint: string }[] } | null {
  try {
    if (uri.startsWith('data:application/json;base64,')) return JSON.parse(Buffer.from(uri.split(',')[1], 'base64').toString('utf8'))
    if (uri.startsWith('data:application/json,')) return JSON.parse(decodeURIComponent(uri.slice('data:application/json,'.length)))
  } catch {}
  return null
}

export type Identity = { agentId: string; registry: string; linked: boolean; detail: string }

// Two-way link (ENSIP-25): the ENS name points at the registry entry, and the entry names the ENS name
export async function checkIdentity(client: PublicClient, name: string, agentId: string | null, text: (n: string, k: string) => Promise<string | null>): Promise<Identity | null> {
  if (!agentId || !/^\d+$/.test(agentId)) return null
  const [record, uri] = await Promise.all([
    text(name, registrationKey(chain.id, IDENTITY_REGISTRY, agentId)),
    client.readContract({ address: IDENTITY_REGISTRY, abi: identityAbi, functionName: 'tokenURI', args: [BigInt(agentId)] }).catch(() => null),
  ])
  const file = uri ? decodeRegistration(uri) : null
  const named = !!file?.services?.some((s) => s.name === 'ENS' && s.endpoint.toLowerCase() === name.toLowerCase())
  const linked = !!record && named
  const detail = !record ? 'ENS has no ENSIP-25 record for this entry' : !uri ? 'no such registry entry' : !named ? 'registry entry names another agent' : `ERC-8004 #${agentId} on ${chain.name}`
  return { agentId, registry: REGISTRY_CAIP10, linked, detail }
}
