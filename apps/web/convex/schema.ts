import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

export default defineSchema({
  // every agent check, from the web app or a merchant at payment time, streamed live to the UI
  checks: defineTable({
    name: v.string(),
    allowed: v.boolean(),
    passed: v.number(),
    total: v.number(),
    failed: v.array(v.string()),
    host: v.optional(v.string()),
    source: v.union(v.literal('web'), v.literal('merchant')),
  }).index('by_name', ['name']),
})
