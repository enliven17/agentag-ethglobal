# Demo video: about 1.5 minutes of slides, then 1.5–2 minutes in the app

Deck: https://agentag-eth.vercel.app/demo-video (arrow keys or space; `#n` opens slide n).
Before recording: open `/lab` in a second tab and press **Run it all** about two minutes before you switch to the app. Record the `/create` part separately (it needs Face ID) and cut it in.

## Part 1 · Slides (about 1.5 minutes, ~210 words)

1. **Cover.** "This is agentag."
2. **The problem.** "AI agents now pay merchants on their own over x402. The merchant sees only a wallet: not who runs it, what it may spend, or whether its owner caused trouble before. Wallets are free, so a banned agent is back tomorrow as a new one."
3. **Identity before payment.** "agentag ties every agent to its owner's passkey. Receipts and reports follow the owner, so a ban also blocks wallets created after it."
4. **Four records.** "Before any money moves, the merchant checks four public records: an ENS name that says who vouches for the agent, the owner's passkey, an on-chain mandate with its cap, hosts and expiry, and the owner's record on Hedera."
5. **Post-quantum.** "Every request is signed twice, once with ML-DSA-65. Breaking one signature isn't enough to get paid, and after the December 2 advisory, that matters."
6. **ENS.** "ENS is the agent's identity: its wallet, its owner, its post-quantum key, an ENSIP-25 link to ERC-8004, how it wants to be paid, the Hedera account it runs, and a status the agent may update itself, and nothing else."
7. **Why Hedera.** "Agents pay per request, so it has to be cheap and fast. They pay in HBAR over x402, and every receipt and report lands on a public, ordered HCS log any merchant can read."
8. **Live, not a mockup.** "It runs end to end on Sepolia, ENSv2 and Hedera with real payments: 11 of 11 live end-to-end tests and a 20-scenario soak run. Let me show you."

## Part 2 · The app (1.5–2 minutes)

1. **Agent report** (`/agent/shop.agentag.eth`, ~20 s). "This is the demo agent. Nine checks, all live: the ENS name resolves, its owner vouches for it, the mandate is active, the post-quantum key matches, and it's in the ERC-8004 registry. Down here, ENS says it's paid in HBAR, it runs this Hedera account with signed consent, and it can update its own status."
2. **A real payment** (home page → *Make the demo agent pay* → HashScan, ~20 s). "One click, and it pays the live merchant over x402. Every check passed, it settled on Hedera, and here is the transaction."
3. **The ban** (`/lab` tab, already running, ~45 s). "Now the part that matters. A rogue owner gets an agent, and it pays like an honest one. Two independent merchants report the owner, not the wallet. The same agent tries again: refused before the paywall. So the owner spins up a brand-new wallet nobody has seen before. Refused on arrival. The ban follows the owner."
4. **Your own agent** (`/create`, recorded separately, ~25 s, optional). "And anyone can do this. A passkey on your phone owns yourname.agentag.eth. You sign the agent's budget with Face ID, no wallet, no gas. Revoke it, and the next payment is refused."

## Close (back to the deck, ~15 s)

9. **What's not solved yet.** "Owners are still cheap to create. Fake reporters are handled, and new owners already start with small limits. Next: owner bonds a ban takes away, mandates enforced by the agent's own wallet, and post-quantum owner keys."
10. **Proof** (show, no narration needed).
11. **Close.** "agentag. Know whose agent pays you, before the money moves."
