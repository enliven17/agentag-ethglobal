// pnpm --filter agent v2 [url] [count]: paid calls to a v2 merchant as AGENT_V2_ENS_NAME
import { payOnceV2 } from './pay.ts'

const url = new URL(process.argv[2] ?? `${process.env.MERCHANT_URL ?? 'http://localhost:4021'}/v2/signal`)
const name = process.env.AGENT_V2_ENS_NAME ?? 'pq.agentag.eth'
if (!process.env.AGENT_V2_PQ_SEED) throw new Error('AGENT_V2_PQ_SEED is not set; run pnpm v2:deploy first')
// pass a count to pay several times in one process: the first call opens a tab, the rest reuse it
const times = Number(process.argv[3] ?? 1)
for (let i = 0; i < times; i++) {
  const r = await payOnceV2({ name, pqSeed: process.env.AGENT_V2_PQ_SEED }, url, { pqRpcUrl: process.env.PQ_RPC_URL })
  console.log(JSON.stringify({ status: r.status, payment: r.payment, body: r.body }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)))
}
