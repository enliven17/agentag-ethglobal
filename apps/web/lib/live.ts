import 'server-only'
import { ConvexHttpClient } from 'convex/browser'
import { api } from '@/convex/_generated/api'
import type { Verdict } from '@ethglobal/core'

const client = process.env.NEXT_PUBLIC_CONVEX_URL ? new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL) : null

// pushes a check to the live feed; never blocks or fails the verification itself
export function publishCheck(v: Verdict, source: 'web' | 'merchant', host?: string) {
  if (!client || !process.env.INGEST_SECRET) return Promise.resolve()
  return client
    .mutation(api.checks.record, {
      secret: process.env.INGEST_SECRET,
      name: v.name,
      allowed: v.allowed,
      passed: v.checks.filter((c) => c.ok).length,
      total: v.checks.length,
      failed: v.checks.filter((c) => !c.ok).map((c) => c.label),
      host,
      source,
    })
    .catch((err) => console.error('live feed write failed', err))
}
