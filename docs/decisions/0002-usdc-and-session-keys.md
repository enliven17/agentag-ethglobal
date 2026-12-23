# 0002: USDC, and a session key for everyday signatures

Date: 23 December 2026 · Status: accepted

## Why

v2 signed everything with ML-DSA-87 and paid in each chain's own coin. Two things stood in the way of anyone using it:

- **Cost.** Checking one ML-DSA-87 signature takes about 5.4M gas. On Avalanche C-Chain, at 7.5 gwei and $5.63 per AVAX (22 December 2026), opening a tab cost about $0.24. Agents pay cents.
- **Currency.** x402 merchants price in USDC. A price in AVAX or ETH moves every day.

## Decision

- Bonds, deposits and payments are in USDC, one amount on every chain.
- A mandate names a secp256k1 **session key**. It signs tabs, vouchers and one-shot payments. ML-DSA-87 still signs enrolling, bonding out, issuing, revoking, withdrawing, reporting, approving and appeals. The agent's requests are still signed with ML-DSA-87 too, which is checked off-chain and costs nothing.

Opening a tab now takes 235k gas, about $0.01 at the same prices.

## What a stolen or broken session key can do

Pay merchants the owner already allowed, up to the cap and the owner's daily limit, until the owner revokes it. It can't take money out, add a merchant, raise a limit, or change the key. `contracts/test/v2/SessionKey.t.sol` checks each of these.

So a quantum attacker who recovers the session key from its signatures gains a bounded annoyance, and none of the owner's authority. That is the trade.

## Considered

- **ML-DSA-44** with the [Fireblocks verifier](https://www.fireblocks.com/blog/post-quantum-signatures-ethereum-cheaper-gas): 1.23M gas, still about $0.05 a tab, unaudited, and a lower security level.
- **Waiting for a precompile.** Ava Labs published a [draft](https://github.com/ava-labs/libevm/pull/329) in December 2026 with no activation date. When a chain ships one, only the verifier adapter changes, and the session key can become optional.

## Still expensive

Registering an ML-DSA-87 key takes about 27M gas, about $1.14 on C-Chain, once for each owner and each agent.
