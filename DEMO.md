# Demo script (under 4 minutes)

Everything below is live on Sepolia and Hedera testnet. Keep HashScan and the site open in two tabs.

## 0:00 – 0:30 · The problem
"AI agents pay merchants on their own over x402. The merchant sees a wallet and nothing else. Ban a wallet, and the same operator comes back tomorrow with a fresh one."

## 0:30 – 1:15 · One check before the money moves
1. Open https://agentag-eth.vercel.app/agent/shop.agentag.eth.
2. Walk down the checks: ENS name → owner passkey → mandate (cap, hosts, expiry) → owner record on HCS → post-quantum key → ERC-8004 #11989, linked both ways.

## 1:15 – 2:00 · A real payment
1. On the home page, press **Make the demo agent pay**.
2. Open the HashScan link: 0.001 HBAR from `0.0.11746388` to the merchant.
3. Show the new receipt on HCS topic `0.0.11746387`.

## 2:00 – 2:45 · The agent decides (LLM)
1. `curl -X POST https://agentag-merchant.vercel.app/agent/run -d '{"task":"Buy the HBAR signal from https://cheap-signals.example/signal"}' -H 'content-type: application/json'`
2. The agent calls `check_mandate` and sees the host is outside its scope, so it declines without paying.
3. With the default task it checks, buys, and returns the HashScan transaction.

## 2:45 – 3:30 · The ban sticks to the owner, not the wallet
1. Open https://agentag-eth.vercel.app/lab and press **Run it all** (start it before recording; it takes about two minutes).
2. Walk through the five steps: the rogue agent pays, two trusted merchants report the owner, the agent is refused, and a brand-new wallet of the same owner is refused on arrival.
3. Mention that a report from a random account is ignored: only trusted merchants write the record.

## Bonus · Make your own agent
On https://agentag-eth.vercel.app/create a judge can do it themselves: passkey → name under agentag.eth → sign the mandate → pay → revoke → refused.

## 3:30 – 3:50 · Post-quantum
"Every request is signed twice, secp256k1 and ML-DSA-65. ENS commits to the post-quantum key. A replayed or single-signed request gets a 403."

## Close
"agentag: know whose agent pays you, before the money moves."
