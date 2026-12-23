# 0001 · ML-DSA verifier, parameter set and chain

Date: 2026-12-06 · Status: accepted, chain amended the same day (see the end)

## Decision

- **Library:** [skalenetwork/mldsa-solidity](https://github.com/skalenetwork/mldsa-solidity) v1.0.0 (MIT), commit `088fee2`, as the submodule `contracts/lib/mldsa-solidity`. It verifies FIPS 204 ML-DSA in its pure variant with an empty context, so signatures made with `@noble/post-quantum` verify unchanged. It is NIST ACVP-tested and returns `false` on malformed input instead of reverting. It is unaudited.
- **Parameter set:** **ML-DSA-87** (CNSA 2.0).
- **Chain for the v2 contracts:** **Base Sepolia (84532)**; see the amendment below (originally Sepolia). Hedera stays the payment rail (x402 in HBAR) and the public log (HCS).
- **`registerParts()`:** 3 (two `registerAPart` calls and one `registerT`).

The fallback candidate, ZKNoxHQ/ETHDILITHIUM (MIT, branch `mldsa87`), was not needed and was not added.

## Measurements

Measured with `forge test` on `contracts/test/spike/Gas.t.sol` (since deleted), using vectors from `@noble/post-quantum` 0.7.1: seed `0x11…11`, message `keccak256("spike")`, empty context. Transaction gas = call gas + 21,000 + calldata.

| | ML-DSA-87 | ML-DSA-65 |
| --- | --- | --- |
| Verify, key registered (tx) | 5.38M | 3.69M |
| Verify, key not registered (call) | 14.10M | 9.15M |
| Registration parts | 3 | 2 |
| Largest part (tx) | 9.68M | 10.59M |
| Noble signature verifies / flipped byte rejected | yes / yes | yes / yes |

Against the plan's limits (verify ≤ 6M, every part ≤ 13.5M on Hedera or ≤ 15M on Sepolia, at most 3 parts), ML-DSA-87 fits on both chains.

## Why Sepolia and not Hedera

The plan's rule only checks per-transaction gas limits, but gas price decides whether the demo can run at all. On 2026-12-06:

| | Gas | Hedera testnet (1,770 gwei-eq.) | Sepolia (0.0007 gwei) |
| --- | --- | --- | --- |
| One ML-DSA-87 verify | 5.38M | ~9.5 HBAR | ~0.000004 ETH |
| Register one key (3 parts) | 23.8M | ~42 HBAR | ~0.000016 ETH |

A single lab run registers two keys and verifies about ten signatures, roughly 150 HBAR on Hedera. That is more than the operator holds and more than the faucet gives. On Sepolia the same run costs a fraction of a cent, and the relayer already pays for the ENS and mandate transactions there.

## Consequences

- `OwnerRegistry` and `MandateVault` deploy to Sepolia next to `AgentMandate` and the ENSv2 names. Bonds and vault balances are in Sepolia ETH.
- x402 payments in HBAR and the HCS receipt and report log stay on Hedera, so the v1 payment path is unchanged.
- Scope for this hackathon: bond, merchant reports and ban, and a mandate the vault enforces on-chain (cap, merchant allowlist, expiry, owner not banned), all authorised by ML-DSA-87. Out of scope for now: tabs, owner keys derived from the passkey PRF, on-chain trust tiers, attestations, appeals, and the v1 cutover.

## Amendment: Base Sepolia, not Sepolia L1

*Corrected 23 December 2026: the 14.6 KB contract measured below is the library's `MLDSAVerifier`, which we don't deploy. Ours has the same name but is a 1.8 KB adapter. What doesn't fit on Sepolia L1 is the 19.1 KB `MLDSAKeyFactory` it depends on, so the conclusion stands.*

The first deploy to Sepolia L1 failed. Sepolia now charges about **1,550 gas per byte of deployed code** instead of 200. We measured this with `eth_estimateGas` and fitted it across contracts of different sizes. Under the 16,777,216 per-transaction cap, nothing larger than about 10 KB fits:

| Contract | Runtime size | Sepolia L1 deploy | Base Sepolia deploy |
| --- | --- | --- | --- |
| MLDSAVerifier | 14.6 KB | 22.98M (over the cap) | 3.22M |
| MLDSAKeyFactory | 19.1 KB | 29.93M (over the cap) | about 4M |
| OwnerRegistry | 5.2 KB | 8.39M | about 1.2M |

Key registration has the same problem: it writes data contracts of up to 24 KB each. Foundry measured with the old pricing, which is why the spike didn't catch it.

The v2 contracts therefore go on **Base Sepolia (84532)**. Its gas price was about 0.006 gwei on 2026-12-06, and it still prices code at 200 gas per byte. ENS names stay on Sepolia L1, x402 payments and the HCS log stay on Hedera, and `apps/setup/src/v2/demo.ts` can target L1 again with `V2_CHAIN=sepolia` once its pricing allows.
