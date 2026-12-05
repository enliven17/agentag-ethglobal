import { after } from 'next/server'
import { toJSON, verifyAgent } from '@ethglobal/core'
import { serverEnv } from '@/lib/env'
import { rememberAgent, topicEntries } from '@/lib/db'
import { publishCheck } from '@/lib/live'

export const dynamic = 'force-dynamic'

const NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\.eth$/

export async function GET(req: Request) {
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
    return new Response(toJSON({ verdict, topic: env.topic, mandate: env.mandate }), { headers: { 'content-type': 'application/json' } })
  } catch (err) {
    console.error('verify failed', err)
    return Response.json({ error: 'could not reach Sepolia or the Hedera mirror node' }, { status: 502 })
  }
}
