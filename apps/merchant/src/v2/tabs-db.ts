// The merchant's record of each tab: the amount it opened with, and the best voucher it holds.
// The voucher is the merchant's money until the tab is closed on-chain, so it is stored before
// the paid response is sent. Postgres when DATABASE_URL is set, memory otherwise (local runs, tests).
import type { Address, Hex } from 'viem'
import { migrate, retry, sql } from '../db.ts'

export type TabRow = { tabId: Hex; chainId: number; agentId: Hex; merchantId: Hex; amount: bigint; expiry: number; openTx: string | null; vault: Address; sessionKey: Address; cumulative: bigint; voucherSig: Hex | null; closeTx: string | null }

const memory = new Map<string, TabRow>()
let ready: Promise<unknown> | null = null
async function table() {
  await migrate()
  ready ??= (async () => {
    await sql!`create table if not exists v2_tabs (tab_id text primary key, agent_id text not null, merchant_id text not null, amount numeric not null,
    expiry bigint not null, open_tx text, cumulative numeric not null default 0, voucher_sig text, close_tx text, at timestamptz not null default now())`
    // tabs from before v2 ran on more than one chain are all on Base Sepolia
    await sql!`alter table v2_tabs add column if not exists chain_id integer not null default 84532`
    // rows without a vault belong to contracts that are no longer used, and are left alone
    await sql!`alter table v2_tabs add column if not exists vault text not null default ''`
    await sql!`alter table v2_tabs add column if not exists session_key text not null default ''`
  })().catch((e) => {
    ready = null
    throw e
  })
  return ready
}

const fromRow = (r: Record<string, unknown>): TabRow => ({
  tabId: r.tab_id as Hex, chainId: Number(r.chain_id), agentId: r.agent_id as Hex, merchantId: r.merchant_id as Hex, amount: BigInt(r.amount as string), expiry: Number(r.expiry),
  vault: r.vault as Address, sessionKey: r.session_key as Address,
  openTx: (r.open_tx as string) ?? null, cumulative: BigInt(r.cumulative as string), voucherSig: (r.voucher_sig as Hex) ?? null, closeTx: (r.close_tx as string) ?? null,
})

export async function getTab(tabId: Hex): Promise<TabRow | null> {
  if (!sql) return memory.get(tabId.toLowerCase()) ?? null
  await table()
  const [r] = (await retry(() => sql!`select * from v2_tabs where tab_id = ${tabId.toLowerCase()}`)) as Record<string, unknown>[]
  return r ? fromRow(r) : null
}

export async function recordOpen(row: Omit<TabRow, 'cumulative' | 'voucherSig' | 'closeTx'>) {
  if (!sql) return void memory.set(row.tabId.toLowerCase(), { ...row, cumulative: 0n, voucherSig: null, closeTx: null })
  await table()
  await retry(() => sql!`insert into v2_tabs (tab_id, chain_id, agent_id, merchant_id, amount, expiry, open_tx, vault, session_key) values (${row.tabId.toLowerCase()}, ${row.chainId}, ${row.agentId}, ${row.merchantId}, ${row.amount.toString()}, ${row.expiry}, ${row.openTx}, ${row.vault.toLowerCase()}, ${row.sessionKey})
    on conflict (tab_id) do nothing`)
}

// only a higher total replaces the stored one; returns false when another request got there first
export async function recordVoucher(tabId: Hex, cumulative: bigint, sig: Hex): Promise<boolean> {
  if (!sql) {
    const t = memory.get(tabId.toLowerCase())
    if (!t || cumulative <= t.cumulative) return false
    memory.set(tabId.toLowerCase(), { ...t, cumulative, voucherSig: sig })
    return true
  }
  await table()
  const rows = await retry(() => sql!`update v2_tabs set cumulative = ${cumulative.toString()}, voucher_sig = ${sig} where tab_id = ${tabId.toLowerCase()} and cumulative < ${cumulative.toString()} returning tab_id`)
  return rows.length > 0
}

export async function recordClose(tabId: Hex, tx: string) {
  if (!sql) {
    const t = memory.get(tabId.toLowerCase())
    if (t) memory.set(tabId.toLowerCase(), { ...t, closeTx: tx })
    return
  }
  await table()
  await retry(() => sql!`update v2_tabs set close_tx = ${tx} where tab_id = ${tabId.toLowerCase()}`)
}

// Open tabs to settle now: full ones, ones within ten minutes of expiry with something to collect, and
// expired ones, whose money goes back to the agent. The daily cron passes `all` and collects every voucher.
export async function dueTabs(opts: { vaults: Address[]; all?: boolean; now?: number }): Promise<TabRow[]> {
  const now = opts.now ?? Math.floor(Date.now() / 1000)
  const vaults = opts.vaults.map((v) => v.toLowerCase())
  const window = opts.all ? 10 ** 9 : 600
  if (!sql) return [...memory.values()].filter((t) => !t.closeTx && vaults.includes(t.vault.toLowerCase()) && (t.expiry + REFUND_MARGIN < now || (t.voucherSig && t.expiry > now && (t.cumulative === t.amount || t.expiry - now <= window))))
  await table()
  const rows = (await retry(() => sql!`select * from v2_tabs where close_tx is null and vault = any(${vaults}::text[]) and (expiry < ${now - REFUND_MARGIN}
    or (voucher_sig is not null and expiry > ${now} and (cumulative = amount or expiry < ${now + window}))) order by expiry limit 40`)) as Record<string, unknown>[]
  return rows.map(fromRow)
}

// the vault refunds only once the chain's own clock is past the expiry
export const REFUND_MARGIN = 60
