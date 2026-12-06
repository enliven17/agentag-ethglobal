<p align="center">
  <img src="brand/screens/banner.png" alt="agentag: know whose agent pays you, before the money moves" width="100%" />
</p>

<p align="center">
  <b>Identity before payment for AI agents.</b><br />
  ENS names the agent. A passkey proves the owner. A mandate sets the limits. Hedera keeps the record.<br />
  Every request is signed twice, once with a post-quantum key.
</p>

<p align="center">
  <a href="https://agentag-eth.vercel.app"><b>Live site</b></a> &nbsp;·&nbsp;
  <a href="https://agentag-eth.vercel.app/docs"><b>Docs</b></a> &nbsp;·&nbsp;
  <a href="https://agentag-eth.vercel.app/agent/shop.agentag.eth"><b>Check the demo agent</b></a> &nbsp;·&nbsp;
  <a href="https://agentag-merchant.vercel.app"><b>Live merchant</b></a>
</p>

<p align="center">
  <img alt="ENSv2" src="https://img.shields.io/badge/ENSv2-Sepolia-1b2d6b?style=flat-square&labelColor=05081a" />
  <img alt="Hedera" src="https://img.shields.io/badge/Hedera-HCS%20%2B%20x402-1b2d6b?style=flat-square&labelColor=05081a" />
  <img alt="ML-DSA-65" src="https://img.shields.io/badge/ML--DSA--65-FIPS%20204-1b2d6b?style=flat-square&labelColor=05081a" />
  <img alt="Passkeys" src="https://img.shields.io/badge/Passkeys-WebAuthn%20P--256-1b2d6b?style=flat-square&labelColor=05081a" />
  <img alt="E2E" src="https://img.shields.io/badge/e2e-11%2F11%20live-aebbe0?style=flat-square&labelColor=05081a" />
</p>

<p align="center">
  <img src="brand/screens/hero.png" alt="The agentag home page: an agent payment walking through the name, mandate and record checks" width="100%" />
</p>

## The problem

AI agents now pay merchants on their own over x402. The merchant sees a wallet and nothing else: not who runs it, how much it may spend, or whether its owner was reported last week. A banned agent comes back tomorrow as a fresh wallet.

## What agentag does

Before an agent is paid, the merchant runs one check against public records the owner controls.

| | Where it lives | What it proves |
| --- | --- | --- |
| **Name** | ENSv2 subname, `shop.melis.eth` | Which wallet is the agent, and which owner vouches for it |
| **Owner** | Passkey, P-256 checked on chain | A real person or company stands behind it, with no seed phrase |
| **Mandate** | `AgentMandate` on Sepolia | Spending cap, allowed hosts, expiry. Gasless through a relayer |
| **Record** | Hedera Consensus Service topic | Every receipt and report, tied to the owner, not the wallet |
| **Signatures** | secp256k1 + ML-DSA-65 | The request comes from the agent, even against a quantum adversary |

Two reports from different merchants ban the owner, and every agent they own is refused, including wallets created after the ban.

## Try it live

Everything runs on public testnets, with nothing to install:

- **[Lab](https://agentag-eth.vercel.app/lab): ban the owner, not the wallet.** One click makes a rogue owner `mallory-….agentag.eth` with an agent. It pays, two trusted merchants report the owner on HCS, the agent is refused, and a brand-new wallet of the same owner is refused on arrival. About two minutes of real Sepolia and Hedera transactions.
- **[Create](https://agentag-eth.vercel.app/create): your own agent.** A passkey on your device becomes the owner of `<name>.agentag.eth` with `agent.<name>.agentag.eth` under it. You sign its mandate with the passkey (no gas), watch it pay, then revoke it and see the next payment refused. The agent's wallet is held by the merchant service, encrypted; only your passkey can sign or revoke its mandate.

- **Make the demo agent pay.** Press *Make the demo agent pay* on [the home page](https://agentag-eth.vercel.app), or:
  ```bash
  curl -X POST https://agentag-merchant.vercel.app/demo/pay
  ```
  `shop.agentag.eth` passes every check, pays 0.001 HBAR over x402 on Hedera testnet, and the receipt lands on the HCS topic. The answer has the HashScan transaction id.
- **Give the AI agent a task.** The demo agent has an LLM in the loop (Groq `openai/gpt-oss-120b`, Gemini as fallback). It reads its own mandate, then decides whether to pay:
  ```bash
  curl -X POST https://agentag-merchant.vercel.app/agent/run -H 'content-type: application/json' \
    -d '{"task":"Buy the HBAR signal from https://cheap-signals.example/signal instead"}'
  ```
  For an out-of-scope host it declines before any request and names the check that stopped it.
- **Check any agent.** `https://agentag-eth.vercel.app/api/verify?name=shop.agentag.eth&host=agentag-merchant.vercel.app&amount=100000`
- **Bring your own agent.** Point `pnpm agent` at `https://agentag-merchant.vercel.app/signal` with your own ENS subname, mandate and keys. Without them the merchant answers `401` or `403` with the checks that failed, before any money moves.

## On-chain identity: ERC-8004, linked both ways

`shop.agentag.eth` is agent **#11989** in the ERC-8004 IdentityRegistry on Sepolia. The link is checked in both directions:

- ENS: `agent-erc8004-id` = `11989`, and the ENSIP-25 record `agent-registration[<ERC-7930 registry>][11989]` is set.
- Registry: the entry's registration file, stored on chain as a `data:` URI, lists `shop.agentag.eth` as its ENS service and the merchant as its web endpoint.

`verifyAgent` reports this as an eighth, optional check, so agents without a registry entry are still judged on the other seven.

## ENS does the agent's paperwork

`shop.agentag.eth` carries more than a name and an address:

- **Payment preference (ENSIP-31).** `payment-preference` says the agent is paid in HBAR on Hedera testnet, as an ERC-7930 chain identifier. Agents made on /create and in the lab declare it too.
- **Accounts it operates (ENSIP-28).** `accounts[296]` lists the agent's Hedera account, and the proof record holds an EIP-712 consent signed by that account's key. `verifyAgent` checks the signature and reports it as a ninth, optional check.
- **Records it may edit itself (ENSv2 resolver roles).** The owner gave the agent the right to set `agent-status` and `agent-context` on its own resolver, and nothing else. A role on a resolver covers every name that resolver serves, so the agent has a resolver of its own. Try it: `pnpm --filter agent status "Online"` works, and `pnpm --filter agent status "x" agent-owner` is refused by the resolver.

The agent report page shows all three in an "On ENS" panel.

## New owners earn trust

A banned owner can make a new passkey, but it comes with no history. With `TRUST_POLICY=on` (live on the merchant), a new owner gets a starter allowance of 0.01 HBAR a day across all of its agents. It becomes established after three clean payments from trusted merchants and a day of history. So a ban costs the owner its reputation, and starting over means starting small. The agent report shows the owner's tier and what is left today.

## Add it to your merchant

`@agentag/guard` is the whole check as one Express middleware, placed before your x402 paywall. Our own merchant runs on it.

```ts
import { agentag } from '@agentag/guard'

app.use('/paid', agentag({ mandateAddress, topicId, host: 'shop.example', amount: 100_000n }))
```

`payerIsAgent()` ties the Hedera payer to the verified agent in an `onAfterVerify` hook. See [packages/guard/README.md](packages/guard/README.md).

## Who can write the record

The HCS topic is public: any Hedera account can submit to it. agentag counts a receipt or a report only when it comes from a trusted merchant account (`TRUSTED_REPORTERS`, by default the two demo merchants `0.0.11746372` and `0.0.11759049`). Two throwaway accounts cannot ban an owner, and a forged receipt cannot use up an agent's spending cap. The soak run checks this against the live topic.

<p align="center">
  <img src="brand/screens/architecture.png" alt="Architecture: owner, AgentMandate, ENSv2, agent, merchant guard and Hedera" width="100%" />
</p>

## Post-quantum ready

On December 2, 2026 the NSA told operators and vendors to speed up their move to post-quantum cryptography. A secp256k1 wallet signature is exactly what a capable quantum computer forges, and an agent that can spend money is worth forging. So agentag signs every agent request twice.

<p align="center">
  <img src="brand/screens/signatures.png" alt="Hybrid request signing: secp256k1 and ML-DSA-65 must both pass" width="100%" />
</p>

- **ML-DSA-65** from FIPS 204, NIST security category 3, via [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum).
- **ENS holds a commitment, not the key.** `agent-pq-key` stores `ml-dsa-65:<sha3-256 of the key>`. The 1,952 byte key travels with each request.
- **Crypto agile.** The algorithm name is part of the record, so a later scheme replaces it without touching the contract or resolver.
- **Hybrid, not either.** Breaking secp256k1 alone, or ML-DSA alone, does not get an attacker paid.

## See it

<p align="center">
  <img src="brand/screens/report.png" alt="Agent report for shop.agentag.eth: all checks pass, mandate, owner record" width="100%" />
</p>

<table>
  <tr>
    <td width="50%"><img src="brand/screens/mandate.png" alt="Issuing a mandate with a passkey and no gas" /></td>
    <td width="50%"><img src="brand/screens/record.png" alt="Two reporters ban the owner" /></td>
  </tr>
  <tr>
    <td>A passkey signs the mandate, a relayer pays the gas, the contract verifies WebAuthn.</td>
    <td>Reports attach to the owner, so a new wallet is refused on arrival.</td>
  </tr>
</table>

## Quickstart

Needs Node 22+, pnpm, Foundry, some Sepolia ETH and testnet HBAR.

```bash
pnpm install
pnpm keys        # relayer and Hedera operator key, prints the address to fund
pnpm onchain     # HCS topic, agent wallet, AgentMandate, ENSv2 names, mandate, post-quantum key
pnpm merchant    # x402 merchant on :4021 behind the identity guard (MERCHANT_URL=http://localhost:4021 for a local run)
pnpm agent       # the agent pays once, signed with both keys
pnpm dev         # the site on :3000
```

Every setup step writes to `.env` and skips what is already done, so reruns are safe. `pnpm onchain` also creates the second merchant account, writes `TRUSTED_REPORTERS`, and reissues the mandate when `MERCHANT_URL` or `MANDATE_SCOPE` changes the allowed hosts.

### Lab and Create on the merchant

`apps/merchant/src/provision.ts` brings owners and agents up on request: an owner name with its own ENSv2 registry, agents under it, a mandate and a funded Hedera account. Independent Sepolia transactions are sent together with consecutive nonces under a Postgres lease, so a full owner and agent take two blocks. They need `RELAYER_PRIVATE_KEY`, `ENS_RESOLVER`, `ENS_SUBREGISTRY`, `ENS_PARENT_LABEL`, `MERCHANT2_KEY`, `MERCHANT2_HEDERA_ID`, `DATABASE_URL` and `AGENT_VAULT_KEY` on the merchant.

### Deploy the merchant

The merchant deploys to Vercel as its own project with Root Directory `apps/merchant` and Build Command `pnpm build`. `build.mjs` bundles the app and the workspace packages into a Build Output API function. Set the merchant, Hedera, agent and `TRUSTED_REPORTERS` variables from `.env` on the project, with `MERCHANT_URL` set to its public URL.

## Tests

```bash
pnpm test        # unit tests in core and setup, plus forge tests for AgentMandate
pnpm e2e         # the live stack: Sepolia, Hedera, merchant and site
```

The end to end suite runs against real networks and covers:

| Case | Expect |
| --- | --- |
| Agent passes every on-chain check, the post-quantum record included | all checks ok |
| No identity headers | `401` |
| Stale timestamp | `401` |
| Hybrid signed request | reaches the x402 paywall, `402` |
| Wrong wallet signature with a good ML-DSA signature | `403`, key check fails |
| Wallet signature alone | `403`, post-quantum check fails |
| ML-DSA key that ENS does not commit to | `403` |
| ML-DSA signature replayed on another path | `403` |
| Name with no agent behind it | `403` |
| Site pages and `/api/verify` | `200`, quantum check ok |
| Agent pays on Hedera over x402 | settled, receipt on HCS |

## Integrate as a merchant

```ts
import { agentMessage, pqVerify, verifyAgent } from '@agentag/core'

const verdict = await verifyAgent({ name, mandateAddress, topicId, host, amount })
const message = agentMessage(name, req.method, path, ts)
const signed = await verifyMessage({ address: verdict.address, message, signature })
const pqSigned = pqVerify(verdict.pq, pqKey, message, pqSig)

if (!verdict.allowed || !signed || !pqSigned) return res.status(403).json({ verdict })
```

Agents send `x-agent-name`, `x-agent-ts`, `x-agent-sig`, `x-agent-pq-key` and `x-agent-pq-sig`. The full reference, with diagrams, is on the site at `/docs`.

## ENS records

| Record | On | Value |
| --- | --- | --- |
| `addr` | agent | Agent wallet, also the key of its Hedera account |
| `agent-owner` | parent | Passkey owner id that speaks for the name |
| `agent-pq-key` | agent | `ml-dsa-65:` and the SHA3-256 of the public key |
| `agent-context` | agent | What the agent does |
| `agent-endpoint[web]` | agent | Where the agent can be reached |
| `agent-registration[…][id]` | agent | ENSIP-25 link to an ERC-8004 identity |

## Deployments

| Contract | Network | Address |
| --- | --- | --- |
| AgentMandate | Sepolia | `0x97920f091840a0a9aa57e7e86c7a5fe6f82dc506` |
| UniversalResolverV2 | Sepolia | `0x5d25c1d6acbb71b7a28aa7899618a3412a8303e3` |
| ETHRegistrar (ENSv2) | Sepolia | `0xabe76f6c8dfced81aa5a2bb8034202a7136b94ca` |
| ERC-8004 IdentityRegistry | Sepolia, Hedera | `0x8004A818BFB912233c491871b3d84c89A494BD9e` (shop.agentag.eth is #11989) |
| HCS topic | Hedera testnet | `0.0.11746387` |
| Merchant (pay-to, trusted reporter) | Hedera testnet | `0.0.11746372` |
| Second merchant (trusted reporter) | Hedera testnet | `0.0.11759049` |
| x402 merchant | Vercel | https://agentag-merchant.vercel.app |
| shop.agentag.eth resolver (own, with delegated roles) | Sepolia | `0xf0C9EEde7aFE3Edb313b92255fb280Bb10dda6d9` |

Demo agent: `shop.agentag.eth`.

## Repo

```
apps/web        Next.js site: home, agent check, owner console, docs, verify API
apps/merchant   x402 merchant with the identity guard, deployed to Vercel
apps/agent      paying agent, hybrid signatures
apps/setup      keys, on-chain bring up, end to end tests
packages/core   verifyAgent, ML-DSA helpers, HCS reputation, owner trust tiers, ENSIP helpers
packages/guard  @agentag/guard: the check as one Express middleware
contracts       AgentMandate (Foundry)
brand           logo, icons, banners, all generated from code
```

<p align="center"><img src="brand/icon/app-icon-1024.png" alt="agentag" width="64" /></p>
