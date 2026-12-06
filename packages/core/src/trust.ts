import type { Entry, Receipt } from './reputation.ts'

export type TrustPolicy = { minReceipts: number; minAgeSeconds: number; starterDailyTinybars: bigint }

export const DEFAULT_TRUST_POLICY: TrustPolicy = { minReceipts: 3, minAgeSeconds: 86400, starterDailyTinybars: 1_000_000n }

export type Trust = {
  tier: 'new' | 'established' | 'banned'
  receipts: number
  firstSeen: number | null
  spentToday: bigint
  dailyLimit: bigint | null
  remainingToday: bigint | null
}

export function ownerTrust(entries: Entry[], owner: string, banned: boolean, now: number, policy = DEFAULT_TRUST_POLICY, trusted?: readonly string[]): Trust {
  const allowed = trusted ? new Set(trusted) : null
  const receipts = entries.filter((e): e is Entry & Receipt => e.kind === 'receipt' && e.owner?.toLowerCase() === owner.toLowerCase() && (!allowed || allowed.has(e.reporter)))
  const firstSeen = receipts.reduce<number | null>((first, e) => first === null ? Number(e.at) : Math.min(first, Number(e.at)), null)
  // the starter allowance follows the owner across all its agent wallets
  const spentToday = receipts.filter((e) => Number(e.at) > now - 86400).reduce((sum, e) => sum + BigInt(e.amount), 0n)
  const tier = banned ? 'banned' : receipts.length >= policy.minReceipts && firstSeen !== null && now - firstSeen >= policy.minAgeSeconds ? 'established' : 'new'
  const dailyLimit = tier === 'new' ? policy.starterDailyTinybars : null
  const remainingToday = dailyLimit === null ? null : spentToday >= dailyLimit ? 0n : dailyLimit - spentToday
  return { tier, receipts: receipts.length, firstSeen, spentToday, dailyLimit, remainingToday }
}
