// pnpm --filter agent v2 [url] [count] [chain id]: paid calls to a v2 merchant as the demo agent of that chain
import { v2 } from '@agentag/core'
import { payOnceV2 } from './pay.ts'

const url = new URL(process.argv[2] ?? `${process.env.MERCHANT_URL ?? 'http://localhost:4021'}/v2/signal`)
const chainId = Number(process.argv[4] ?? v2.DEFAULT_CHAIN)
const name = chainId === v2.DEFAULT_CHAIN ? (process.env.AGENT_V2_ENS_NAME ?? 'pq.agentag.eth') : process.env[v2.envKey(chainId, 'AGENT_ENS_NAME')]
if (!name) throw new Error(`no demo agent on chain ${chainId}; run pnpm v2:deploy --chain ${chainId} first`)
if (!process.env.AGENT_V2_PQ_SEED) throw new Error('AGENT_V2_PQ_SEED is not set; run pnpm v2:deploy first')
// pass a count to pay several times in one process: the first call opens a tab, the rest reuse it
const times = Number(process.argv[3] ?? 1)
for (let i = 0; i < times; i++) {
  const r = await payOnceV2({ name, pqSeed: process.env.AGENT_V2_PQ_SEED }, url, { chainId, pqRpcUrl: v2.rpcOf(chainId) })
  console.log(JSON.stringify({ status: r.status, payment: r.payment, body: r.body }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)))
}
