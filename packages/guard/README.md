# @agentag/guard

Take payment from AI agents, and refuse the ones whose owner is not in good standing.

There are two middlewares. **`@agentag/guard/tabs`** (v2) is the whole paid endpoint: USDC on every chain agentag runs on. **`@agentag/guard`** (v1) is the check alone, in front of an x402 paywall of your own on Hedera.

Testnets only. Neither the contracts nor this package has been audited. Not on npm yet: build it from this repository with `pnpm pack` in `packages/core` and `packages/guard`.

## `@agentag/guard/tabs`

```ts
import express from 'express'
import { tabGuard } from '@agentag/guard/tabs'

const gate = tabGuard({
  merchantId: '0x…',                    // your id in the OwnerRegistry
  relayerKey: process.env.RELAYER_KEY,  // any funded wallet: pays gas, holds no authority
  price: 1_000n,                        // 0.001 USDC per call
})

const app = express().use(express.json())
app.use('/signal', gate.middleware)
app.post('/signal', (req, res) => res.json({ answer: 42, paid: res.locals.agentag.receipt }))
setInterval(() => gate.settleDue({ all: true }), 3_600_000)
```

`GET /signal` answers 402 with one option per chain. `POST /signal` reaches your handler only when the agent passed every check and paid:

- its name, on ENS or in the ERC-8004 registry, points at its key and its vault, and the owner signed for that name
- its mandate is active, names you, and covers the amount
- its owner is bonded, within its daily limit, and **not banned on any chain you are set up on**
- its voucher is signed by the session key in the mandate, for exactly the next amount

`settleDue` collects what you are owed. An agent locks a tab once and then pays with vouchers off-chain; those are worth nothing after the tab expires (23 hours by default), so call it at least a few times a day.

| Option | Default | |
| --- | --- | --- |
| `merchantId`, `relayerKey`, `price` | required | |
| `tabAmount` | ten calls | what an agent locks at once |
| `tabTtl` | `82800` | seconds, one day at most |
| `deployments` | every known one | the chains you take payment on; the first is the default |
| `db` | memory | where vouchers are kept. **Memory loses unpaid vouchers on restart**; implement `TabDb` for anything real |
| `lock` | memory | needed when several instances share a `db` |
| `rpcUrls`, `sepoliaRpcUrl` | public RPCs | |

To be paid you need an id in the `OwnerRegistry`: a registered ML-DSA-87 key, a bond, and the governor's approval. There is no self-service page for this yet; `apps/setup/src/v2/deploy.ts` shows the calls.

## `@agentag/guard` (v1)

Express middleware that checks an agent's identity, mandate, reputation, and wallet and ML-DSA request signatures before an x402 paywall. Accepted verdicts are available as `res.locals.agentag`, and `payerIsAgent` compares a Hedera payer account's EVM alias to the verified agent address.

Use an existing x402 resource server configured for your payment network (`server` below):

```ts
import express from 'express'
import { paymentMiddleware } from '@x402/express'
import { agentag } from '@agentag/guard'
import { server } from './payments.ts'
const app = express()
const mandateAddress = '0x0000000000000000000000000000000000000001'
const amount = 100_000n
app.use('/signal', agentag({ mandateAddress, topicId: '0.0.123', host: 'shop.example', amount }))
const accepts = { scheme: 'exact', network: 'hedera:testnet', payTo: '0.0.456', price: { amount: amount.toString(), asset: '0.0.0' } } as const
app.use(paymentMiddleware({ 'GET /signal': { accepts } }, server))
app.get('/signal', (_req, res) => res.json({ agent: res.locals.agentag.name }))
app.listen(4021)
```

Replace the example addresses, topic, host, and price with your merchant's settings. Place the guard before `paymentMiddleware` on each protected route. In an x402 `onAfterVerify` hook, pass the request's verified verdict to `await payerIsAgent(payerAccountId, verdict)` and abort with `payer_not_agent` when it returns false. The helper reads the core-configured Hedera mirror node and propagates lookup errors.

Agents must send:

| Header | Value |
| --- | --- |
| `x-agent-name` | Agent ENS name |
| `x-agent-ts` | Unix timestamp in seconds |
| `x-agent-sig` | Hex wallet signature of `agentMessage(name, method, path, ts)` from `@agentag/core` |
| `x-agent-pq-key` | Base64 ML-DSA public key matching the agent's ENS commitment |
| `x-agent-pq-sig` | Base64 ML-DSA signature of the same message, produced by core's `pqSign` |

Sign the original request path without its query string, including any Express mount prefix. Missing identity headers or stale timestamps return 401, failed trust or signature checks return 403 with a verdict (bigints as strings), and verification errors return 502.

| Option | Type | Default / purpose |
| --- | --- | --- |
| `mandateAddress` | `Address` | Required mandate contract address |
| `topicId` | `string` | Required HCS reputation topic |
| `host` | `string` | Required merchant hostname for mandate scope |
| `amount` | `bigint \| ((req: Request) => bigint)` | Required payment amount, or per-request amount function |
| `rpcUrl` | `string` | Core's default RPC |
| `maxSkewSeconds` | `number` | `300`, maximum timestamp skew in either direction |
| `verifyOptions` | `Record<string, unknown>` | Extra core verification inputs, such as `trusted` or `trustPolicy` when supported; request and merchant fields take precedence |
| `verify` | `typeof verifyAgent` | Core's `verifyAgent`; injectable for tests |
