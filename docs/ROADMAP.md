# Roadmap: multichain, starting with Avalanche

Written 23 December 2026. Work happens on the `feat/avalanche` branch; `main` and the live services stay as they are until a phase is finished and tested.

**Goal.** One answer for merchants that sell to AI agents: *should I take this agent's money, and has its owner been banned?* On whatever chain the agent pays from. Avalanche is added next to Base, not instead of it.

**Not a goal.** A token, or limits and policies on the payer's side; others already build those.

## Phase 1: the same v2 on more than one chain

- A chain table in core (RPC, explorer, coin) instead of a hard-coded Base Sepolia.
- One merchant serves several chains: the 402 offer lists one option per chain, and the agent pays on its own.
- **A ban counts everywhere.** An owner's key id is the same on every chain, so the merchant asks every registry it knows, and a ban on one refuses the owner on all. Without this, moving chains would erase a ban.
- Deploy to Avalanche Fuji (43113) and run the lab there.

**Status, 23 December:** code and tests done, rehearsed on a fork of Fuji. Waiting for test AVAX.

Done when: the full lab passes on Fuji, Base still passes, and an owner banned on one chain is refused on the other.

## Phase 2: USDC

x402 commerce is priced in USDC, and nobody quotes in AVAX or ETH. The vault holds an ERC-20, chosen at deployment; bonds are in the same token.

Done when: a lab run on Fuji bonds, pays, slashes and refunds in USDC.

## Phase 3: signatures that make sense at mainnet prices

Measured on C-Chain on 22 December 2026 (7.5 gwei, AVAX $5.63): opening a tab costs about $0.24 and registering a key about $1.14 with ML-DSA-87. That cannot carry payments of a few cents.

- Everyday signatures (open a tab, vouchers, requests) use a cheap session key.
- ML-DSA-87 stays where it is rare and matters most: the owner's bond, issuing and revoking mandates, naming the session key.
- When a chain ships an ML-DSA precompile, only the verifier contract changes. Ava Labs published a [draft](https://github.com/ava-labs/libevm/pull/329) on 7 December 2026, with no activation date.

**This changes a standing decision** ("every authorising signature in v2 is ML-DSA-87"), so it needs the owner's yes before work starts.

Done when: opening a tab costs under $0.01 on C-Chain at the prices above.

## Phase 4: fit the ecosystem

- Identity from ERC-8004, which is on both chains, so an agent without an ENS name can be checked too.
- Bans and clean payments written back as ERC-8004 feedback, readable without us.
- `@agentag/guard` for v2: one line in a merchant's server, published to npm.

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
| Phase 1 | Test AVAX for the relayer on Fuji |
| Phase 2 | Test USDC on Fuji (Circle's faucet) |
| Phase 3 | Yes or no to the signature change |
| Phase 5 | Conversations with merchants, and the grant application |
