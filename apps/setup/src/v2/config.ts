// The v2 testnet constants, in wei of the chain's own coin. Kept small: one relayer pays every bond
// and deposit in the demos. Mainnet values would be orders of magnitude larger.
// AVAX is worth far less than ETH, so amounts on Fuji are 100 times larger to mean something similar.
const SCALE: Record<number, bigint> = { 43113: 100n }

export function configFor(chainId: number) {
  const k = SCALE[chainId] ?? 1n
  return {
    // fixed in the registry when it is deployed
    registry: {
      minBond: k * 10n ** 14n, // 0.0001 ETH to enroll an owner
      merchantBond: k * 10n ** 14n,
      reportPenalty: k * 2n * 10n ** 13n, // what a reporter loses when an appeal overturns its report
      unbondDelay: 86_400n, // a day between asking for the bond back and getting it
      challengeWindow: 120n, // two minutes for the owner to appeal before a ban is final
      banThreshold: 2,
      tier1Age: 3_600n, // an hour of history, two merchants and three paid tabs for tier 1
      tier1Tabs: 3,
      tierDailyLimit: [k * 2n * 10n ** 12n, k * 2n * 10n ** 13n, k * 2n * 10n ** 14n] as const,
    },
    price: k * 10n ** 11n, // per /v2/signal call
    tabAmount: k * 10n ** 12n, // ten calls per tab
    // the demo agent, the lab's agent and agents made on /v2/create
    demo: { cap: k * 10n ** 14n, deposit: k * 5n * 10n ** 13n },
    lab: { cap: k * 10n ** 13n, deposit: k * 2n * 10n ** 12n },
    create: { cap: k * 5n * 10n ** 12n, deposit: k * 3n * 10n ** 12n },
  }
}

export const MAX_TAB_TTL = 86_400n
// close to the vault's one-day maximum, so the merchant's daily cron sees nearly every tab before it expires
export const TAB_TTL = 82_800

export const MERCHANT_HOSTS = ['agentag-merchant.vercel.app', 'second-merchant.example'] as const
