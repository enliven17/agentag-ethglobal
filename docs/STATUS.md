# Status

Last updated: 23 December 2026. Keep this file short and current: update it whenever something here changes, and delete what is no longer true.

## Where the project stands

A testnet product being turned from a hackathon demo into multichain infrastructure for merchants, following [ROADMAP.md](ROADMAP.md).

- **Live on the merchant, from `main`:** v1, and v2 in USDC on Base Sepolia and Avalanche Fuji. On 23 December 2026 the live merchant took payments on both chains and ran the full lab on Fuji.
- Merchant: https://agentag-merchant.vercel.app (v2 under `/v2`)
- **The site is down.** https://agentag-eth.vercel.app answers DEPLOYMENT_NOT_FOUND since some time after 22 December: the Vercel project that served it, in a teammate's account, is gone or disconnected. Pushes no longer deploy it. The code builds.
- **`@agentag/core` and `@agentag/guard` are packable but not on npm.** Publishing needs an account that owns the scope, and the repository has no license.

## Live on testnet

| What | Where |
| --- | --- |
| v1 demo agent | `shop.agentag.eth` |
| v2 demo agents | `pq.agentag.eth` on Base, `avax.agentag.eth` on Fuji; same owner, tier 0 (two new tabs a day) until `pnpm v2:deploy --chain <id> --warm`; mandates expire around 21 February 2027 |
| Base Sepolia | OwnerRegistry `0xce9301f523394d4e99b8a3afd1ed4162484534dd`, MandateVault `0xd3bc904a18dd162373f3bfc2a254cd55ec105190`, MLDSAVerifier `0x4974927d9f01364aa83cdf3efd4c86f490d0acfa` |
| Avalanche Fuji | OwnerRegistry `0x07b3bc6254b9423f1a8198b92eebfc533da15b79`, MandateVault `0xa4cc39ecdccb91e414a174fd8e0ddcf2aca4f60e`, MLDSAVerifier `0x0ca4742a35d95fe25de464af5bab4d35cde3bc7c` |

Every other address is in the README under Deployments. Earlier v2 contracts, which paid in ETH and AVAX, are retired; `.env` keeps them under `V2_0_` and `V2_1_`. A redeploy changes `DEPLOYMENTS` in `networks.ts`, the README, the docs page, this file, the Vercel variables and the agents' ENS records. One relayer pays all gas, bonds and deposits on Sepolia, Base Sepolia and Fuji, so check its gas and its USDC first when live flows start failing.

## Not verified

- **`/v2/create` with a real passkey.** Only tested with a simulated PRF output.
- **Bans across chains on the USDC contracts.** Proven on the previous contracts with the same check; not repeated since.

## Open, by importance

1. Before real funds: an independent audit of the contracts and the ML-DSA library, a real identity check behind the attester role, and managed keys instead of environment variables.
2. Tabs are collected by a daily cron. One opened just after a run can expire uncollected if no other paid call comes in. A more frequent cron needs Vercel Pro (`V2_CLOSE_SCHEDULE`).
3. `pnpm v2:e2e` was planned and not written; `pnpm e2e` covers v1 only.
4. `payOnceV2` answers 402 by hand; it is not registered as a scheme in the `@x402/core` client.

## Decided, don't reopen without the owner

- v1 stays. The original plan's last step, deleting it, was dropped.
- ML-DSA-87 signs everything that carries authority in v2; a limited session key signs small payments ([0002](decisions/0002-usdc-and-session-keys.md)).
- Small values everywhere: a 0.10 USDC bond and 0.001 USDC per call. The constants are in `apps/setup/src/v2/config.ts`; registry settings are fixed at deployment.
