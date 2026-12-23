import type { Address, Hex, PublicClient } from 'viem'
import { mandateVaultAbi, ownerRegistryAbi } from './abi.ts'

export const STATUSES = ['None', 'Active', 'Unbonding', 'PendingBan', 'Appealed', 'Banned', 'Withdrawn'] as const
export type OwnerStatus = (typeof STATUSES)[number]

export type OwnerView = {
  status: OwnerStatus
  bond: bigint
  joinedAt: number
  banAt: number
  tier: 0 | 1 | 2
  dailyLimit: bigint
  spentToday: bigint
  attested: boolean
  paidTabs: number
  distinctMerchants: number
}

export type MandateView = { ownerId: Hex; nameNode: Hex; cap: bigint; spent: bigint; expiry: number; epoch: number; revoked: boolean; sessionKey: Address; balance: bigint }

const ZERO = `0x${'0'.repeat(64)}` as Hex

export async function readOwner(c: PublicClient, registry: Address, ownerId: Hex): Promise<OwnerView> {
  const [o, [tier, dailyLimit, spentToday]] = await Promise.all([
    c.readContract({ address: registry, abi: ownerRegistryAbi, functionName: 'owners', args: [ownerId] }),
    c.readContract({ address: registry, abi: ownerRegistryAbi, functionName: 'tierOf', args: [ownerId] }),
  ])
  return {
    status: STATUSES[o.status] ?? 'None',
    bond: o.bond,
    joinedAt: Number(o.joinedAt),
    banAt: Number(o.banAt),
    tier: tier as 0 | 1 | 2,
    dailyLimit,
    spentToday,
    attested: o.attested,
    paidTabs: Number(o.paidTabs),
    distinctMerchants: Number(o.distinctMerchants),
  }
}

// null when the agent has never been given a mandate
export async function readMandate(c: PublicClient, vault: Address, agentId: Hex): Promise<MandateView | null> {
  const [m, balance] = await Promise.all([
    c.readContract({ address: vault, abi: mandateVaultAbi, functionName: 'mandateOf', args: [agentId] }),
    c.readContract({ address: vault, abi: mandateVaultAbi, functionName: 'balanceOf', args: [agentId] }),
  ])
  if (m.ownerId === ZERO) return null
  return { ownerId: m.ownerId, nameNode: m.nameNode, cap: m.cap, spent: m.spent, expiry: Number(m.expiry), epoch: Number(m.epoch), revoked: m.revoked, sessionKey: m.sessionKey, balance }
}

export async function readMerchant(c: PublicClient, registry: Address, merchantId: Hex): Promise<{ payTo: Address; hostHash: Hex; active: boolean }> {
  const [m, active] = await Promise.all([
    c.readContract({ address: registry, abi: ownerRegistryAbi, functionName: 'merchants', args: [merchantId] }),
    c.readContract({ address: registry, abi: ownerRegistryAbi, functionName: 'isActiveMerchant', args: [merchantId] }),
  ])
  return { payTo: m.payTo, hostHash: m.hostHash, active }
}
