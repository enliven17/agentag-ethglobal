import { mutation, query } from './_generated/server'
import { v } from 'convex/values'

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
    if (check.name.length > 255 || check.failed.length > 20) throw new Error('invalid check')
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
