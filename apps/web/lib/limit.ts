import 'server-only'

// Per-instance sliding window. Serverless instances do not share it, so it blunts bursts
// rather than enforcing a global quota; anything that costs money also checks Neon (see relay).
const hits = new Map<string, number[]>()

export function allow(key: string, max: number, windowMs: number) {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= max) {
    hits.set(key, recent)
    return false
  }
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k)
  return true
}

export function clientIp(req: Request) {
  return req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

export const tooMany = (retryAfter: number) =>
  Response.json({ error: 'too many requests, slow down' }, { status: 429, headers: { 'retry-after': String(retryAfter), 'cache-control': 'no-store' } })
