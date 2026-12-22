// The v2 testnet constants, in wei on Base Sepolia. Kept small: one relayer pays every bond and
// deposit in the demos. Mainnet values would be orders of magnitude larger.
export const V2_CONFIG = {
  minBond: 10n ** 14n, // 0.0001 ETH to enroll an owner
  merchantBond: 10n ** 14n,
  reportPenalty: 2n * 10n ** 13n, // what a reporter loses when an appeal overturns its report
  unbondDelay: 86_400n, // a day between asking for the bond back and getting it
  challengeWindow: 120n, // two minutes for the owner to appeal before a ban is final
  banThreshold: 2,
  tier1Age: 3_600n, // an hour of history, two merchants and three paid tabs for tier 1
  tier1Tabs: 3,
  tierDailyLimit: [2n * 10n ** 12n, 2n * 10n ** 13n, 2n * 10n ** 14n] as const,
} as const

export const MAX_TAB_TTL = 86_400n
export const PRICE = 10n ** 11n // per /v2/signal call
export const TAB_AMOUNT = 10n ** 12n // ten calls per tab
// close to the vault's one-day maximum, so the merchant's daily cron sees nearly every tab before it expires
export const TAB_TTL = 82_800

export const MERCHANT_HOSTS = ['agentag-merchant.vercel.app', 'second-merchant.example'] as const
