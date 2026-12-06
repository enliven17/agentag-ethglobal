# Demo video: slides, live demo, close

Open https://agentag-eth.vercel.app/demo-video. Arrow keys or space move between slides, and `#n` in the URL opens slide n. About 4 minutes in total. Start `/lab` → **Run it all** in a second tab about two minutes before you reach slide 9.

## Slides (about 2 minutes)

1. **Cover.** "This is agentag. Know whose agent pays you, before the money moves."
2. **The problem.** "AI agents now pay merchants on their own over x402. The merchant sees a wallet and nothing else: not who runs it, not how much it may spend, not whether its owner was reported before. Ban the wallet, and the same operator is back tomorrow with a new one."
3. **The idea.** "So we built a credit bureau for AI agents. Every agent is tied to its owner's passkey. Receipts, reports and trust follow the owner, not the wallet. Two reports, and every agent that owner runs is refused, including wallets made after the ban."
4. **Four records.** "The merchant runs one check against four public records the owner controls: an ENS name, a passkey, a spending mandate on Sepolia, and the owner's record on Hedera."
5. **The flow.** "Every request is signed twice, with the wallet key and a post-quantum ML-DSA key. Our guard middleware checks name, owner, mandate, budget, record and trust. If anything fails, it's a 403 before any money moves. If not, the agent pays in HBAR over x402 and the receipt goes to Hedera Consensus Service."
6. **Trust.** "And a new passkey doesn't reset anything. New owners start with a small daily limit. Trust is earned with clean payments, so starting over means starting small."
7. **ENS.** "ENS is the agent's whole identity: its wallet, its owner, its post-quantum key, its ERC-8004 entry, how it wants to be paid, the accounts it runs with signed consent, and even a status record its owner lets it update itself."
8. **Architecture.** "The owner signs with a passkey on Sepolia. The agent holds one key that is both its ENS address and its Hedera account. The merchant runs our guard in front of x402, and reads the owner's record back from Hedera's mirror node."

## Live demo (about 1.5 minutes): slide 9, then the tabs

9. **"Live, not a mockup."** Switch to the `/lab` tab that is already running.
   - Step 1–2: "Here a rogue owner gets an agent, and it pays like any honest one. Every check passes, and the payment settles on Hedera."
   - Step 3: "Now two independent merchants report the owner, not the wallet."
   - Step 4: "The same agent tries again, and it's refused before the paywall."
   - Step 5: "So the owner does what every scammer does and spins up a brand-new wallet that nobody has seen before. Refused on arrival. The ban follows the owner."
   - Optional, if there's time: open `/create`. "And anyone can do this: a passkey on your phone owns yourname.agentag.eth, you sign the agent's budget with Face ID, no wallet, no gas."

## Close (about 30 seconds)

10. **Proof.** "Everything you just saw is on chain: payments and reports on Hedera, mandates and ENS records on Sepolia. Every link is here."
11. **Close.** "Any x402 merchant can add this in one line. agentag: know whose agent pays you, before the money moves."
