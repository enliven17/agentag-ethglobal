import { after } from 'next/server'
import { toJSON, verifyAgent } from '@ethglobal/core'
import { serverEnv } from '@/lib/env'
import { rememberAgent, topicEntries } from '@/lib/db'
import { publishCheck } from '@/lib/live'
import { allow, clientIp, tooMany } from '@/lib/limit'

export const dynamic = 'force-dynamic'

const NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\.eth$/

// Identical lookups are served by Vercel's CDN, so a burst on one name costs one function run
const CACHE = 'public, s-maxage=20, stale-while-revalidate=120'

export async function GET(req: Request) {
  if (!allow(`verify:${clientIp(req)}`, 30, 60_000)) return tooMany(60)
  const url = new URL(req.url)
  const name = url.searchParams.get('name')?.toLowerCase() ?? ''
  const host = url.searchParams.get('host') ?? undefined
  const amount = url.searchParams.get('amount')
  if (!NAME.test(name) || name.length > 255) return Response.json({ error: 'not an ENS subname' }, { status: 400 })
  if (amount && !/^\d{1,30}$/.test(amount)) return Response.json({ error: 'amount must be an integer' }, { status: 400 })
  try {
    const env = serverEnv()
    const entries = await topicEntries(env.topic)
    const verdict = await verifyAgent({ name, host, amount: amount ? BigInt(amount) : undefined, mandateAddress: env.mandate, topicId: env.topic, rpcUrl: env.rpcUrl, entries })
    after(() => Promise.allSettled([rememberAgent(verdict), publishCheck(verdict, 'web', host)]))
    return new Response(toJSON({ verdict, topic: env.topic, mandate: env.mandate }), { headers: { 'content-type': 'application/json', 'cache-control': CACHE } })
  } catch (err) {
    console.error('verify failed', err)
    return Response.json({ error: 'could not reach Sepolia or the Hedera mirror node' }, { status: 502 })
  }
}
