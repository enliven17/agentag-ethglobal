# agentag: guide for coding agents

agentag lets a merchant check an AI agent before taking its money: who owns it, what it may spend, and whether its owner has been banned. Bans follow the owner, not the wallet. Testnets only.

Read [docs/STATUS.md](docs/STATUS.md) next: what is live, what is untested, what is open. [README.md](README.md) is the full product description.

## Two versions run side by side

| | v1 | v2 |
| --- | --- | --- |
| Chains | ENS and AgentMandate on Sepolia, payments and reports on Hedera testnet | ENS on Sepolia, contracts on the chains in `packages/core/src/v2/networks.ts`: Base Sepolia (84532), Avalanche Fuji (43113) |
| Owner key | passkey, P-256 | ML-DSA-87, derived in the browser from the passkey's PRF output |
| Agent signature | secp256k1 plus ML-DSA-65, in headers | requests ML-DSA-87, in the POST body; tabs and vouchers a secp256k1 session key named in the mandate |
| Payment | x402 `exact`, HBAR | x402-shaped `agentag-tab` vouchers, in USDC |
| Mandate enforced by | the merchant | the vault that holds the money |
| Bans | reports on an HCS topic | OwnerRegistry: reports, 120 s to appeal, bond slashed |
| Code | `packages/core/src/*.ts`, `apps/merchant/src/*.ts` | the `v2/` folder next to each of those, `apps/web/app/v2` |

**Never remove or change v1 behaviour.** The demo and the video run on it. v2 work is additive and stays under `v2/` folders and `/v2` routes.

## Layout

```
apps/web        Next.js site: check, create, lab, console, docs, deck (/demo-video), v2 pages
apps/merchant   Express x402 merchant. app.ts is v1; src/v2 is everything under /v2
apps/agent      paying clients: src/pay.ts (v1), src/v2/pay.ts (payOnceV2)
apps/setup      keys, on-chain bring-up, e2e and soak, v2 deploy and demo scripts
packages/core   verifyAgent, reputation, trust, ENS helpers; src/v2: verifyAgentV2, tabs, digests, chain
packages/guard  @agentag/guard, the v1 check; @agentag/guard/tabs, the whole v2 paid endpoint
contracts       Foundry: AgentMandate (v1), src/v2: OwnerRegistry, MandateVault, MLDSAVerifier
docs/decisions  why the ML-DSA verifier and the chain were chosen
```

Where to start in v2: `packages/core/src/v2/verify.ts` (the nine checks, plus `elsewhere` when the merchant is on several chains), `packages/core/src/v2/tab.ts` (payment scheme, both sides), `packages/guard/src/tabs.ts` (the paid endpoint and settlement; the merchant only plugs in its database).

## Commands

Node 22+, pnpm, Foundry. After cloning: `git submodule update --init --recursive && pnpm install`.

```bash
pnpm test                 # offline: every package's unit tests, then forge test
cd apps/web && node --test --experimental-strip-types lib/owner-key.test.ts   # not part of pnpm test
npx tsc --noEmit -p .     # run inside each package you touched; there is no root typecheck
pnpm --filter web build   # before deploying web changes

pnpm merchant             # merchant on :4021
pnpm dev                  # site on :3000
pnpm v2:abi               # after `forge build`, whenever contracts/src/v2 changes
pnpm --filter setup v2:fixtures   # after changing signed actions; CrossCheck.t.sol reads the result
```

These spend testnet funds and use real networks: `pnpm e2e`, `pnpm soak`, `pnpm onchain`, `pnpm v2:deploy [--chain id]`, `pnpm v2:demo [merchant url] [chain id]`, `pnpm --filter agent v2 [url] [count] [chain id]`.

To rehearse a deployment for free, run `anvil --fork-url <rpc>`, give the relayer a balance with `anvil_setBalance`, and run `ENV_FILE=<copy of .env> pnpm v2:deploy --chain <id> --no-ens`, with `V2_<id>_RPC_URL` in that copy pointing at anvil.

For a local merchant, override the URL, because `.env` may hold the live one and the lab would then call production:

```bash
cd apps/merchant && MERCHANT_URL=http://localhost:4021 npx tsx --env-file=../../.env src/server.ts
```

A local merchant with `DATABASE_URL` set shares the production database.

## Rules

- Commit straight to `main` with small, descriptive messages. No pull requests. No co-author trailers.
- Run the tests and typechecks for what you touched before pushing.
- Never commit or print `.env`. It holds the relayer, governor, merchant and agent keys. New variables also go in `.env.example`, without values.
- Say plainly what was not tested. Don't describe the project as audited or ready for real funds.
- Style: no semicolons, single quotes, two spaces. Comments are short and say why. Solidity: custom errors, an event for every state change, checks-effects-interactions.
- Site copy is plain and short. Reuse the components in `apps/web/components` (`Flow.tsx` has the step pages' parts).

## Deploying

- **Site:** https://agentag-eth.vercel.app, Vercel project `agentag-eth`. A push does not deploy it. From the repo root:
  ```bash
  VERCEL_ORG_ID=team_LpTg31Wm7JKCrknFtd8xxFJr VERCEL_PROJECT_ID=prj_4hbeqyuJrRrvWRJHDg7LdR8ZkJ3b vercel deploy --prod --yes
  ```
  The two ids point the command at the site; without them the same command deploys the merchant.
- **Merchant:** run `vercel deploy --prod --yes` from the **repo root** (that folder is linked; `apps/merchant` is not). This changes the live service, so ask first.
- The merchant's Vercel account is on Hobby: a cron may run at most once a day, or the deploy fails.
- New merchant variables must be added to its Vercel project before the deploy.

## Traps already hit

- **Base RPC.** Don't use `sepolia.base.org` for sending. It is load balanced, lost transactions and reported stale nonces. The default is PublicNode (`packages/core/src/v2/networks.ts`).
- **Sepolia L1 can't hold the ML-DSA key factory** (19 KB; our verifier is a 1.8 KB adapter on top of it). Contract code costs about 1,550 gas per byte there, over the per-transaction limit. See [docs/decisions/0001-pq-verifier.md](docs/decisions/0001-pq-verifier.md).
- **ML-DSA-87 signatures don't fit in headers** (4.6 KB each, the key 2.6 KB; Node answers 431). They go in the POST body.
- **Two contracts are named `MLDSAVerifier`**, the library's and ours. Ours is `contracts/out/v2/MLDSAVerifier.sol/`.
- **Digests exist twice**, in `Digests.sol` and `packages/core/src/v2/digests.ts`, and must match byte for byte. `CrossCheck.t.sol` guards this.
- **ENS reads lag** a block or two behind writes on public RPCs. After creating a name, wait until it resolves before paying (see `untilVerified` in the v2 lab).
- **Serverless has no shared memory.** Anything the next request needs goes in Postgres. On-chain sends take the `relayer` or `relayer-pq` lock (`relayer-pq-<chain id>` off Base), and each tab has its own.
- **Tab totals can drift** after a lost response. The merchant's refusal carries `tab`, and the agent corrects itself with `resyncTab`. It must never accept a total above what it signed.
- **Rate limits:** the labs and `/v2/create/start` allow one start per visitor every 2 minutes, and failed starts count.
- **A ban must hold on every chain.** Registries are separate, but an owner's key id is the same on all of them. Anything that decides whether to serve an agent goes through `verify` in `apps/merchant/src/v2/state.ts`, which asks every configured registry and refuses when one can't be read. Reads fall back to other RPCs (`readTransport`); sends never do, so a transaction can't go out twice.
- **The vault, the merchant and the client must agree on what a valid voucher is.** The vault rejects high-s signatures, so `verifySession` does too; otherwise a merchant would serve calls it can never collect.
- **`TabDb.due` in the merchant's SQL repeats `isDue` in the guard.** Change both.
- **v2 owner binding:** `pq.agentag.eth` sits under a v1 owner, so its v2 owner is in its own `agent-owner-v2` record. Other v2 agents use the parent's `agent-owner`.
