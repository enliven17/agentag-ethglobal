# Roadmap: multichain, starting with Avalanche

Written 23 December 2026. Each phase is built on its own branch and reaches `main` and the live services when it is finished and tested.

**Goal.** One answer for merchants that sell to AI agents: *should I take this agent's money, and has its owner been banned?* On whatever chain the agent pays from. Avalanche is added next to Base, not instead of it.

**Not a goal.** A token, or limits and policies on the payer's side; others already build those.

## Phase 1: the same v2 on more than one chain

- A chain table in core (RPC, explorer, coin) instead of a hard-coded Base Sepolia.
- One merchant serves several chains: the 402 offer lists one option per chain, and the agent pays on its own.
- **A ban counts everywhere.** An owner's key id is the same on every chain, so the merchant asks every registry it knows, and a ban on one refuses the owner on all. Without this, moving chains would erase a ban.
- Deploy to Avalanche Fuji (43113) and run the lab there.

**Status: done on testnet, 23 December 2026.** All three conditions below were met from a local merchant. The live merchant doesn't have it yet.

Done when: the full lab passes on Fuji, Base still passes, and an owner banned on one chain is refused on the other.

## Phase 2: USDC (code done)

x402 commerce is priced in USDC, and nobody quotes in AVAX or ETH. Bonds and payments are in USDC, with the same amounts on every chain.

**Status, 23 December:** written, tested, and rehearsed on forks of Fuji and Base Sepolia with the real USDC contract, on the `feat/usdc-session` branch. Waiting for test USDC to deploy.

Done when: a lab run on Fuji bonds, pays, slashes and refunds in USDC.

## Phase 3: signatures that make sense at mainnet prices (code done)

Opening a tab went from 5.6M gas to 235k: from about $0.24 to about $0.01 on C-Chain at December prices. A session key named in the mandate signs small payments; ML-DSA-87 keeps everything that carries authority. See [decision 0002](decisions/0002-usdc-and-session-keys.md). It ships with phase 2.

Left: registering a key still costs about $1.14, once per owner and per agent. Ava Labs published a [draft ML-DSA precompile](https://github.com/ava-labs/libevm/pull/329) on 7 December 2026, with no activation date.

## Phase 4: fit the ecosystem (partly done)

- **Done:** agents can be named by their ERC-8004 entry on any known chain, so ENS is optional.
- **Done:** `@agentag/guard/tabs`, the whole paid endpoint as one middleware, installed and run in a project outside this repository.
- **Left:** publishing to npm (needs the `@agentag` scope and a license), a way for a new merchant to enroll without us, and writing bans back as ERC-8004 feedback.

Done when: a merchant we did not write takes a payment using only the published package and its README.

## Phase 5: find out whether anyone wants it

- Three to five real x402 merchants run the guard on testnet.
- Apply for a Team1 Mini Grant; post our gas measurements and ML-DSA-87 use case on the Ava Labs draft.
- **Stop here if no merchant installs it.** Mainnet does not fix missing demand.

## Phase 6: mainnet

Only after an independent audit of the contracts and the ML-DSA library, managed keys instead of environment variables, and a real identity check behind the attester.

## Needed from the owner

| For | What |
| --- | --- |
| Phase 2 | Test USDC for the relayer on Fuji and Base Sepolia (faucet.circle.com) |
| Phase 4 | An npm account that owns `@agentag`, and a license for the repository |
| Site | A new Vercel home: the project that served it is gone |
| Phase 5 | Conversations with merchants, and the grant application |
