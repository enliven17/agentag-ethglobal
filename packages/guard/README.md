# @agentag/guard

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
