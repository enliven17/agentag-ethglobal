# Demo video script

Two parts: the deck at https://agentag-eth.vercel.app/demo-video, then the live app. Arrow keys or space move between slides, and `#n` opens slide n.

Before recording:

- Open `/lab` in a second tab and press **Run it all** about two minutes before you switch to the app.
- Record the `/create` part separately, because it needs Face ID, and cut it in.

---

## Part 1 · The deck

### 1. Cover

> This is agentag. Know whose agent pays you, before the money moves.

### 2. The problem

> AI agents now pay merchants on their own over x402, with no human in the loop. All the merchant sees is a wallet address: not who runs the agent, how much it's allowed to spend, or whether its owner has caused trouble before. Wallets are free to create, so a banned agent can come back tomorrow as a new one, and merchants can't tell a trusted agent from a stranger.

### 3. Identity before payment

> agentag ties every agent to its owner's passkey, so receipts and reports follow the owner, and a ban also blocks wallets created after it.

### 4. Live, not a mockup

> It runs end to end on Sepolia, ENSv2 and Hedera with real x402 payments. It passes 11 out of 11 live end-to-end tests plus a 20-scenario soak run. On the left, the payments and reports on Hedera; in the middle, the passkey-signed mandates, the agent's ERC-8004 entry and its own ENS update on Sepolia; on the right, v2 on Base Sepolia: a bonded owner, a mandate the vault enforces, and a ban that slashes the bond, all signed with ML-DSA-87. Every one of them is a real transaction you can open.

### 5. Post-quantum ready

> Every request is signed twice, once with ML-DSA-65, FIPS 204. Breaking one signature isn't enough to get paid. After the NSA's December 2 advisory, that matters even more.

### 6. ENS is the agent's identity

> Every agent gets an ENSv2 subname such as shop.agentag.eth, which merchants resolve through UniversalResolverV2 on Sepolia. The agent's records hold its wallet address, its post-quantum key commitment, what it does, where it can be reached, and an ENSIP-25 link to its ERC-8004 identity. The parent name holds the owner's passkey ID, so anyone can check who vouches for the agent. ENS also says how the agent wants to be paid, with ENSIP-31, and which Hedera account it runs, with ENSIP-28. And the owner lets the agent update its own status, and nothing else.

### 7. Why Hedera

> Agents pay per request, so every payment and every receipt has to be cheap and fast. Hedera handles both sides: agents pay in HBAR over x402, and each receipt and report goes to a Hedera Consensus Service topic. That topic is a public, ordered log that can't be edited, and any merchant can read it from the mirror node without running its own infrastructure. The agent's Hedera account uses the same key as its ENS address, so the merchant can confirm that whoever paid is really that agent.

### 8. What's not solved yet

> Owners are still cheap to create. Fake reporters are handled now, because only trusted merchant accounts can count toward a ban. But an owner is just a passkey, and anyone can make a new one. Before mainnet, owners should post a bond that a ban takes away, new owners should start with small spending limits, and we've already started on that, and the mandate should be enforced by the agent's wallet itself, not only by the merchants that check it. Bonds and the enforced mandate are already running in v2 on Base Sepolia, every signature ML-DSA-87: a ban slashes the owner's bond, and the vault refuses any payment outside the mandate before money moves.

### 9. How we solve it

> Before any money moves, the merchant runs one check against public records. An ENS name says which wallet the agent is and which owner vouches for it. A passkey ties the agent to its owner, with no seed phrase and no gas. An on-chain mandate sets the agent's spending cap, the hosts it may pay, and when it expires. And a Hedera record holds every receipt and report, tied to the owner rather than the wallet. Let me show you.

---

## Part 2 · The app

### A. Check an agent · `/agent/shop.agentag.eth`

> This is the demo agent, shop.agentag.eth. The merchant runs nine checks, all live: the ENS name resolves to the agent's wallet, its owner vouches for it from agentag.eth, the mandate is active and in budget, the request is signed with its post-quantum key, the owner's record is clean, and it's listed as ERC-8004 agent 11989, linked both ways with ENSIP-25. Down here, ENS says it's paid in HBAR on Hedera, the Hedera account it runs has signed its consent, and the agent keeps its own status up to date.

### B. A real payment · home page → *Make the demo agent pay* → HashScan

> One click, and the agent pays the live merchant over x402. Every check passed before the paywall, the payment settled on Hedera, and here is the transaction on HashScan. The receipt went to the owner's record on HCS.

### C. Identity before payment · `/lab` (already running)

> Now the part that matters. A rogue owner gets an agent, and it pays like any honest one. Two independent merchants report the owner, not the wallet. The same agent tries again, and it's refused before the paywall. So the owner does what every scammer does and spins up a brand-new wallet that nobody has seen before. Refused on arrival. The ban follows the owner.

### D. Make your own agent · `/create` (recorded separately)

> And anyone can do this. A passkey on your phone becomes the owner of yourname.agentag.eth, with an agent under it. You sign its budget with Face ID: no wallet, no gas, no seed phrase. It pays. Revoke the mandate with the same passkey, and the next payment is refused.

### E. Close · back to the deck, slide 10

> agentag. Know whose agent pays you, before the money moves.

---

## Timing

| Part | Spoken | Time |
| --- | --- | --- |
| Deck, slides 1–9 | about 500 words | 3 to 3.5 min |
| App, A to D | about 300 words | 2 min |

For a tighter cut of about 1.5 minutes on the deck, read only the first sentence of slides 4, 6 and 7, and the first two sentences of slide 8.
