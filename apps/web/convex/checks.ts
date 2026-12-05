import { mutation, query } from './_generated/server'
import { v } from 'convex/values'

const QUIET_MS = 30_000

// Writers prove they are our server or a merchant we run with a shared secret
export const record = mutation({
  args: {
    secret: v.string(),
    name: v.string(),
    allowed: v.boolean(),
    passed: v.number(),
    total: v.number(),
    failed: v.array(v.string()),
    host: v.optional(v.string()),
    source: v.union(v.literal('web'), v.literal('merchant')),
  },
  handler: async (ctx, { secret, ...check }) => {
    if (!process.env.INGEST_SECRET || secret !== process.env.INGEST_SECRET) throw new Error('unauthorized')
    if (check.name.length > 255 || check.failed.length > 20 || (check.host?.length ?? 0) > 255) throw new Error('invalid check')
    // skip repeats so the feed and every subscriber only wake up for real changes
    const last = await ctx.db.query('checks').withIndex('by_name', (q) => q.eq('name', check.name)).order('desc').first()
    if (last && last.allowed === check.allowed && last.source === check.source && last.host === check.host && Date.now() - last._creationTime < QUIET_MS) return
    await ctx.db.insert('checks', check)
  },
})

export const latest = query({
  args: { name: v.optional(v.string()) },
  handler: async (ctx, { name }) =>
    name
      ? ctx.db.query('checks').withIndex('by_name', (q) => q.eq('name', name)).order('desc').take(12)
      : ctx.db.query('checks').order('desc').take(12),
})
