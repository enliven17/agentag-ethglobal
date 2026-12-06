import { neon } from '@neondatabase/serverless'

// Shared Postgres for every serverless instance: demo quotas, the relayer lock, lab runs and created agents
export const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null

let ready: Promise<unknown> | null = null
export function migrate() {
  if (!sql) throw new Error('DATABASE_URL is required')
  ready ??= (async () => {
    await sql`create table if not exists demo_runs (id bigserial primary key, ip text not null, at timestamptz not null default now())`
    await sql`create table if not exists locks (name text primary key, until timestamptz not null)`
    await sql`create table if not exists lab_runs (id text primary key, ip text not null, state jsonb not null, at timestamptz not null default now())`
    await sql`create table if not exists owner_spend (owner text not null, day date not null, spent numeric not null, primary key (owner, day))`
    await sql`create table if not exists made_agents (name text primary key, owner text not null, label text not null, state jsonb not null, ip text not null, at timestamptz not null default now())`
  })().catch((e) => {
    ready = null
    throw e
  })
  return ready
}

// A lease in Postgres: held only while nonces are handed out and transactions broadcast
export async function withLock<T>(name: string, fn: () => Promise<T>, leaseMs = 30_000): Promise<T> {
  await migrate()
  const db = sql!
  for (let i = 0; ; i++) {
    const got = await db`insert into locks (name, until) values (${name}, now() + ${`${leaseMs} milliseconds`}::interval)
      on conflict (name) do update set until = excluded.until where locks.until < now() returning name`
    if (got.length) break
    if (i > 120) throw new Error(`lock ${name} is busy`)
    await new Promise((r) => setTimeout(r, 400))
  }
  try {
    return await fn()
  } finally {
    await db`delete from locks where name = ${name}`
  }
}

// count-and-insert in one locked transaction, so instances cannot both take the last slot
export async function takeQuota(table: 'demo_runs', ip: string, perIpSeconds: number, perHour: number, lockId: number): Promise<'ok' | 'ip' | 'hour'> {
  await migrate()
  const db = sql!
  const rows = await db.transaction((tx) => [
    tx`select pg_advisory_xact_lock(${lockId})`,
    tx`insert into demo_runs (ip)
      select ${`${table}:${lockId}:${ip}`} where
        (select count(*) from demo_runs where ip = ${`${table}:${lockId}:${ip}`} and at > now() - ${`${perIpSeconds} seconds`}::interval) = 0
        and (select count(*) from demo_runs where ip like ${`${table}:${lockId}:%`} and at > now() - interval '1 hour') < ${perHour}
      returning id`,
  ])
  if ((rows[1] as unknown[]).length) return 'ok'
  const [{ mine }] = (await db`select count(*)::int as mine from demo_runs where ip = ${`${table}:${lockId}:${ip}`} and at > now() - ${`${perIpSeconds} seconds`}::interval`) as { mine: number }[]
  return mine ? 'ip' : 'hour'
}

// a dropped connection to Neon should not lose a step that already ran on chain
export async function retry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn()
    } catch (e) {
      if (i >= tries - 1) throw e
      await new Promise((r) => setTimeout(r, 800 * (i + 1)))
    }
  }
}

// Reserves a new owner's starter allowance before the paywall, in one statement, so parallel
// requests cannot all pass on the same receipt snapshot (receipts reach HCS only after settlement).
export async function reserveOwnerSpend(owner: string, amount: bigint, limit: bigint): Promise<boolean> {
  await migrate()
  const rows = await retry(() => sql!`insert into owner_spend (owner, day, spent) select ${owner.toLowerCase()}, current_date, ${amount.toString()}::numeric where ${amount.toString()}::numeric <= ${limit.toString()}::numeric
    on conflict (owner, day) do update set spent = owner_spend.spent + excluded.spent
    where owner_spend.spent + excluded.spent <= ${limit.toString()}::numeric
    returning spent`)
  return rows.length > 0
}
