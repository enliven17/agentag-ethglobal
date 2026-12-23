# Status

Last updated: 23 December 2026. Keep this file short and current: update it whenever something here changes, and delete what is no longer true.

## Where the project stands

A complete testnet demo, built for ETHGlobal; the hackathon is over. v1 and v2 are both deployed. v2 is being made multichain on the `feat/avalanche` branch, following [ROADMAP.md](ROADMAP.md); `main` and the live services don't have it yet.

**Phase 1 so far:** the code serves several chains, and a ban on one refuses the owner on all. The Fuji deployment and the pay, report, ban and slash sequence passed on a local fork, and the real Fuji node accepted a genuine ML-DSA-87 signature and rejected a tampered one in a read-only call. **Next:** test AVAX for the relayer, then `pnpm v2:deploy --chain 43113` and a lab run there. The v2 lab and create pages already have a chain choice, which appears once the merchant reports more than one chain; the `/v2` overview and the docs page still describe Base Sepolia only.

- Site: https://agentag-eth.vercel.app (v2 at `/v2`, `/v2/lab`, `/v2/create`)
- Merchant: https://agentag-merchant.vercel.app (v2 under `/v2`)

## Live on testnet

| What | Where |
| --- | --- |
| v1 demo agent | `shop.agentag.eth` |
| v2 demo agent | `pq.agentag.eth`, owner at trust tier 1 (about 20 new tabs a day); mandate expires 17 February 2027 |
| MLDSAVerifier | Base Sepolia `0x4974927d9f01364aa83cdf3efd4c86f490d0acfa` |
| OwnerRegistry | Base Sepolia `0xfd89108dd7dde89ecbb4b85b86a5b869a39f4b5a` |
| MandateVault | Base Sepolia `0x9d9aa785501f2b01d60fba251f50d38261d40105` |

Every other address is in the README under Deployments. An earlier v2 registry (`0xe2d1…fe74`) and vault (`0xde21…aca2`) are retired. One relayer pays all gas, bonds and deposits on Sepolia and Base Sepolia, so check its balance first when live flows start failing.

## Not verified

- **`/v2/create` with a real passkey.** Only tested with a simulated PRF output.
- **The merchant deployed on 22 December** (tab settlement fixes). The same code passed on Base Sepolia from a local merchant, but the deployed one has not been exercised. `pnpm v2:demo https://agentag-merchant.vercel.app` does it in about four minutes.

## Open, by importance

1. Before real funds: an independent audit of the contracts and the ML-DSA library, a real identity check behind the attester role, and managed keys instead of environment variables.
2. Tabs are collected by a daily cron. One opened just after a run can expire uncollected if no other paid call comes in. A more frequent cron needs Vercel Pro (`V2_CLOSE_SCHEDULE`).
3. `pnpm v2:e2e` was planned and not written; `pnpm e2e` covers v1 only.
4. `payOnceV2` answers 402 by hand; it is not registered as a scheme in the `@x402/core` client.

## Decided, don't reopen without the owner

- v1 stays. The original plan's last step, deleting it, was dropped.
- Every authorising signature in v2 is ML-DSA-87. The roadmap proposes changing this in phase 3; it needs a yes first.
- Small values everywhere: a 0.0001 ETH bond and 0.0000001 ETH per call. The constants are in `apps/setup/src/v2/config.ts`; registry settings are fixed at deployment.
