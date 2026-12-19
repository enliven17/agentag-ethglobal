// The merchant's record of each tab: the amount it opened with, and the best voucher it holds.
// The voucher is the merchant's money until the tab is closed on-chain, so it is stored before
// the paid response is sent. Postgres when DATABASE_URL is set, memory otherwise (local runs, tests).
import type { Hex } from 'viem'
import { migrate, retry, sql } from '../db.ts'

export type TabRow = { tabId: Hex; agentId: Hex; merchantId: Hex; amount: bigint; expiry: number; openTx: string | null; cumulative: bigint; voucherSig: Hex | null; closeTx: string | null }

const memory = new Map<string, TabRow>()
let ready: Promise<unknown> | null = null
async function table() {
  await migrate()
  ready ??= sql!`create table if not exists v2_tabs (tab_id text primary key, agent_id text not null, merchant_id text not null, amount numeric not null,
    expiry bigint not null, open_tx text, cumulative numeric not null default 0, voucher_sig text, close_tx text, at timestamptz not null default now())`
  return ready
}

const fromRow = (r: Record<string, unknown>): TabRow => ({
  tabId: r.tab_id as Hex, agentId: r.agent_id as Hex, merchantId: r.merchant_id as Hex, amount: BigInt(r.amount as string), expiry: Number(r.expiry),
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
  await retry(() => sql!`insert into v2_tabs (tab_id, agent_id, merchant_id, amount, expiry, open_tx) values (${row.tabId.toLowerCase()}, ${row.agentId}, ${row.merchantId}, ${row.amount.toString()}, ${row.expiry}, ${row.openTx})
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

// open tabs worth closing now: spent in full, or within ten minutes of expiry with something to collect
export async function dueTabs(now = Math.floor(Date.now() / 1000)): Promise<TabRow[]> {
  if (!sql) return [...memory.values()].filter((t) => !t.closeTx && t.voucherSig && t.expiry > now && (t.cumulative === t.amount || t.expiry - now <= 600))
  await table()
  const rows = (await retry(() => sql!`select * from v2_tabs where close_tx is null and voucher_sig is not null and expiry > ${now}
    and (cumulative = amount or expiry - ${now} <= 600)`)) as Record<string, unknown>[]
  return rows.map(fromRow)
}
