// pnpm v2:demo [merchant url] [chain id]: the whole v2 story through the merchant's lab, every step on-chain:
// a bonded owner, a tab payment the vault enforces, two reports, the challenge window, the ban and the
// slash, the agent refused, a new agent of the banned owner refused a mandate, and a new owner starting
// at tier 0. Writes docs/v2-demo-run.json. Needs a merchant with v2 configured (pnpm v2:deploy).
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { v2 } from '@agentag/core'
import { readEnv } from '../env.ts'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const env = readEnv()
const base = process.argv[2] ?? env.MERCHANT_URL ?? 'http://localhost:4021'
const lab = `${base.replace(/\/$/, '')}/v2/lab`
const chainId = Number(process.argv[3] ?? v2.DEFAULT_CHAIN)
const net = v2.networkOf(chainId)
const outFile = chainId === v2.DEFAULT_CHAIN ? 'docs/v2-demo-run.json' : `docs/v2-demo-run-${chainId}.json`
const STEPS = ['pay', 'report', 'finalize', 'retry', 'fresh', 'newOwner'] as const
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000))


async function post(path: string, body: object = {}) {
  const res = await fetch(`${lab}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

console.log(`v2 lab on ${lab}, ${net.name}\n`)
const start = await post('/start', { chain: chainId })
if (start.status !== 200) throw new Error(`start: ${start.status} ${JSON.stringify(start.body)}`)
const id = start.body.id as string
console.log(`start     owner ${start.body.owner} bonded (${start.body.enrollTx}), mandate ${start.body.issueTx}`)
const out: Record<string, unknown> = { start: start.body }
for (const step of STEPS) {
  let r = await post(`/${id}/${step}`)
  while (r.status === 425) {
    const wait = Number(r.body.retryAfter ?? 10)
    console.log(`${step.padEnd(9)} challenge window open, ${wait}s to go`)
    await sleep(wait)
    r = await post(`/${id}/${step}`)
  }
  if (r.status !== 200) throw new Error(`${step}: ${r.status} ${JSON.stringify(r.body)}`)
  out[step] = r.body
  const b = r.body
  const line: Record<string, () => string> = {
    pay: () => `paid through a tab: ${b.tx}`,
    report: () => `two merchants reported: ${(b.reports as string[]).join(' ')}; ${b.status} until ${new Date(Number(b.banAt) * 1000).toISOString()}`,
    finalize: () => `no appeal: ${b.status}, ${b.slashed} ${net.symbol} bond slashed to the reporters (${b.tx})`,
    retry: () => `the banned owner's agent pays: ${b.status === 403 ? `refused, ${(b.checks as { id: string; ok: boolean }[]).filter((c) => !c.ok).map((c) => c.id).join(', ')}` : `NOT refused (${b.status})`}`,
    fresh: () => `a new agent of the same owner: ${b.refused ? `the vault refuses its mandate, ${b.refused}` : 'NOT refused'}`,
    newOwner: () => `a new owner starts over: bond ${b.bond} ${net.symbol}, tier ${b.tier}, ${b.dailyLimit} ${net.symbol} a day (${b.tx})`,
  }
  console.log(`${step.padEnd(9)} ${line[step]()}`)
}
writeFileSync(`${ROOT}${outFile}`, `${JSON.stringify({ at: new Date().toISOString(), chain: net.name, merchant: base, steps: out }, null, 2)}\n`)
console.log(`\nWrote ${outFile}`)
