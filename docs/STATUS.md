# Status

Last updated: 23 December 2026. Keep this file short and current: update it whenever something here changes, and delete what is no longer true.

## Where the project stands

A testnet product being turned from a hackathon demo into multichain infrastructure for merchants, following [ROADMAP.md](ROADMAP.md).

- **`main`, live on the merchant:** v1, and v2 on Base Sepolia and Avalanche Fuji, paying in each chain's own coin.
- **`feat/usdc-session`, not deployed:** v2 in USDC with session keys, `@agentag/guard/tabs`, ERC-8004 names, new `/v2` page. It uses new contracts. Rehearsed on forks of both chains.
- **The site is down.** https://agentag-eth.vercel.app answers DEPLOYMENT_NOT_FOUND since some time after 22 December: the Vercel project that served it, in a teammate's account, is gone or disconnected. Pushes no longer deploy it.
- Merchant: https://agentag-merchant.vercel.app (v2 under `/v2`)

**To ship the branch:** get test USDC for the relayer on both chains; settle the open tabs (`POST /v2/tabs/close`); rename the old `V2_*` registry and vault lines in `.env`; run `pnpm v2:deploy` for each chain; put the addresses in `DEPLOYMENTS` (`packages/core/src/v2/networks.ts`), the README and here; update the six Vercel variables; merge; deploy the merchant; run `pnpm v2:demo` on both chains. The deploy also moves the ENS records of `pq` and `avax.agentag.eth`, so the old live v2 stops recognising them until the new merchant is up.

## Live on testnet

| What | Where |
| --- | --- |
| v1 demo agent | `shop.agentag.eth` |
| v2 demo agent | `pq.agentag.eth`, owner at trust tier 1 (about 20 new tabs a day); mandate expires 17 February 2027 |
| MLDSAVerifier | Base Sepolia `0x4974927d9f01364aa83cdf3efd4c86f490d0acfa` |
| OwnerRegistry | Base Sepolia `0xfd89108dd7dde89ecbb4b85b86a5b869a39f4b5a` |
| MandateVault | Base Sepolia `0x9d9aa785501f2b01d60fba251f50d38261d40105` |
| v2 demo agent on Fuji | `avax.agentag.eth`, owner at tier 0 (two new tabs a day); mandate expires 21 February 2027 |
| MLDSAVerifier | Avalanche Fuji `0x0ca4742a35d95fe25de464af5bab4d35cde3bc7c` |
| OwnerRegistry | Avalanche Fuji `0xe2d13a7e205aad9138d848aedce32ee3fb61fe74` |
| MandateVault | Avalanche Fuji `0xde219690b07a52c543706674970ea35cd538aca2` |

Every other address is in the README under Deployments. On **Base**, `0xe2d1…fe74` and `0xde21…aca2` are retired contracts from an earlier v2; on Fuji the same addresses are the current ones (same deployer, same nonces). One relayer pays all gas, bonds and deposits on Sepolia, Base Sepolia and Fuji, so check its balance first when live flows start failing.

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
- ML-DSA-87 signs everything that carries authority in v2; a limited session key signs small payments ([0002](decisions/0002-usdc-and-session-keys.md)).
- Small values everywhere: on the branch, a 0.10 USDC bond and 0.001 USDC per call. The constants are in `apps/setup/src/v2/config.ts`; registry settings are fixed at deployment.
