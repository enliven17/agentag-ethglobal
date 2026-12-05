import 'server-only'
import './env'
import { neon } from '@neondatabase/serverless'
import { readTopic, type Entry, type Verdict } from '@mandote/core'

const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null

let ready: Promise<unknown> | null = null
// one statement at a time: an index must not race the table it indexes; a failed run is retried on the next call
function migrate() {
  if (!sql) return null
  ready ??= (async () => {
    await sql`create table if not exists hcs_entries (
      topic text not null, seq integer not null, kind text not null, owner text not null, agent text not null,
      name text not null, host text not null, amount text, reason text, tx text, reporter text not null, at text not null,
      primary key (topic, seq))`
    await sql`create index if not exists hcs_entries_owner on hcs_entries (lower(owner))`
    await sql`create table if not exists relay_log (id bigserial primary key, ip text not null, owner text not null, at timestamptz not null default now())`
    await sql`create index if not exists relay_log_at on relay_log (at)`
    await sql`create table if not exists agents (
      name text primary key, parent text not null, address text, owner text, cap text, expiry bigint,
      revoked boolean, scope text, allowed boolean not null, checked_at timestamptz not null default now())`
  })().catch((err) => {
    ready = null
    throw err
  })
  return ready
}

// Neon mirrors the HCS topic. Each read pulls only messages newer than the last stored sequence,
// so verification stays fast however long the record grows. Without a database it reads the mirror node directly.
const SYNC_EVERY = 15_000
let cached: { topic: string; at: number; entries: Entry[] } | null = null

export async function topicEntries(topic: string): Promise<Entry[]> {
  if (cached?.topic === topic && Date.now() - cached.at < SYNC_EVERY) return cached.entries
  const entries = await syncTopic(topic)
  cached = { topic, at: Date.now(), entries }
  return entries
}

async function syncTopic(topic: string): Promise<Entry[]> {
  if (!sql) return readTopic(topic)
  await migrate()
  const [{ last }] = (await sql`select coalesce(max(seq), 0) as last from hcs_entries where topic = ${topic}`) as { last: number }[]
  const fresh = (await readTopic(topic, undefined, last)).filter((e) => e.seq > last)
  for (const e of fresh) {
    await sql`insert into hcs_entries (topic, seq, kind, owner, agent, name, host, amount, reason, tx, reporter, at)
      values (${topic}, ${e.seq}, ${e.kind}, ${e.owner}, ${e.agent}, ${e.name}, ${e.host},
        ${'amount' in e ? e.amount : null}, ${'reason' in e ? e.reason : null}, ${'tx' in e ? e.tx ?? null : null}, ${e.reporter}, ${e.at})
      on conflict do nothing`
  }
  const rows = (await sql`select * from hcs_entries where topic = ${topic} order by seq`) as Record<string, string | number | null>[]
  return rows.map((r) => ({
    v: 1, kind: r.kind, owner: r.owner, agent: r.agent, name: r.name, host: r.host, reporter: r.reporter, at: r.at, seq: Number(r.seq),
    ...(r.kind === 'receipt' ? { amount: r.amount, tx: r.tx ?? undefined } : { reason: r.reason }),
  })) as Entry[]
}

export async function rememberAgent(v: Verdict) {
  if (!sql) return
  await migrate()
  await sql`insert into agents (name, parent, address, owner, cap, expiry, revoked, scope, allowed)
    values (${v.name}, ${v.parent}, ${v.address}, ${v.owner}, ${v.mandate?.cap.toString() ?? null}, ${v.mandate?.expiry ?? null},
      ${v.mandate?.revoked ?? null}, ${v.mandate?.scope.join(',') ?? null}, ${v.allowed})
    on conflict (name) do update set address = excluded.address, owner = excluded.owner, cap = excluded.cap, expiry = excluded.expiry,
      revoked = excluded.revoked, scope = excluded.scope, allowed = excluded.allowed, checked_at = now()`
}

export async function knownAgents(limit = 24) {
  if (!sql) return []
  await migrate()
  return (await sql`select name, parent, allowed, checked_at from agents order by checked_at desc limit ${limit}`) as { name: string; parent: string; allowed: boolean; checked_at: string }[]
}

// The relayer pays gas, so its quota is global and durable: per IP per hour and per owner per day
export async function relayAllowed(ip: string, owner: string) {
  if (!sql) return true
  await migrate()
  const [row] = (await sql`select
      count(*) filter (where ip = ${ip} and at > now() - interval '1 hour') as by_ip,
      count(*) filter (where owner = ${owner} and at > now() - interval '1 day') as by_owner,
      count(*) filter (where at > now() - interval '1 hour') as total
    from relay_log where at > now() - interval '1 day'`) as { by_ip: string; by_owner: string; total: string }[]
  if (Number(row.by_ip) >= 6 || Number(row.by_owner) >= 12 || Number(row.total) >= 120) return false
  await sql`insert into relay_log (ip, owner) values (${ip}, ${owner})`
  return true
}
