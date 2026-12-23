// The v2 testnet constants, in USDC's smallest unit (1_000_000 is 1 USDC), the same on every chain.
// Kept small because one relayer pays every bond and deposit in the demos.
export const V2_CONFIG = {
  // fixed in the registry when it is deployed
  registry: {
    minBond: 100_000n, // 0.10 USDC to enroll an owner
    merchantBond: 100_000n,
    reportPenalty: 20_000n, // what a reporter loses when an appeal overturns its report
    unbondDelay: 86_400n, // a day between asking for the bond back and getting it
    challengeWindow: 120n, // two minutes for the owner to appeal before a ban is final
    banThreshold: 2,
    tier1Age: 3_600n, // an hour of history, two merchants and three paid tabs for tier 1
    tier1Tabs: 3,
    tierDailyLimit: [20_000n, 200_000n, 2_000_000n] as const, // 0.02, 0.20 and 2 USDC a day
  },
  price: 1_000n, // 0.001 USDC per /v2/signal call
  tabAmount: 10_000n, // ten calls per tab
  // the demo agent, the lab's agent and agents made on /v2/create
  demo: { cap: 1_000_000n, deposit: 200_000n },
  lab: { cap: 100_000n, deposit: 20_000n },
  create: { cap: 50_000n, deposit: 30_000n },
} as const

export const MAX_TAB_TTL = 86_400n
// close to the vault's one-day maximum, so the merchant's daily cron sees nearly every tab before it expires
export const TAB_TTL = 82_800

export const MERCHANT_HOSTS = ['agentag-merchant.vercel.app', 'second-merchant.example'] as const
