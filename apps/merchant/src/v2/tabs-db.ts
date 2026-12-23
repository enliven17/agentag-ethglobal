// The merchant's record of each tab: the amount it opened with, and the best voucher it holds.
// The voucher is the merchant's money until the tab is closed on-chain, so it is stored before
// the paid response is sent. Postgres when DATABASE_URL is set, memory otherwise (local runs, tests).
import type { Address, Hex } from 'viem'
import { memoryTabDb, REFUND_MARGIN, type TabDb, type TabRow } from '@agentag/guard/tabs'
import { migrate, retry, sql } from '../db.ts'

const memory = memoryTabDb()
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

const postgres: TabDb = {
  async get(tabId) {
    await table()
    const [r] = (await retry(() => sql!`select * from v2_tabs where tab_id = ${tabId.toLowerCase()}`)) as Record<string, unknown>[]
    return r ? fromRow(r) : null
  },
  async open(row) {
    await table()
    await retry(() => sql!`insert into v2_tabs (tab_id, chain_id, agent_id, merchant_id, amount, expiry, open_tx, vault, session_key) values (${row.tabId.toLowerCase()}, ${row.chainId}, ${row.agentId}, ${row.merchantId}, ${row.amount.toString()}, ${row.expiry}, ${row.openTx}, ${row.vault.toLowerCase()}, ${row.sessionKey})
      on conflict (tab_id) do nothing`)
  },
  // only a higher total replaces the stored one; false when another request got there first
  async voucher(tabId, cumulative, sig) {
    await table()
    const rows = await retry(() => sql!`update v2_tabs set cumulative = ${cumulative.toString()}, voucher_sig = ${sig} where tab_id = ${tabId.toLowerCase()} and cumulative < ${cumulative.toString()} returning tab_id`)
    return rows.length > 0
  },
  async close(tabId, tx) {
    await table()
    await retry(() => sql!`update v2_tabs set close_tx = ${tx} where tab_id = ${tabId.toLowerCase()}`)
  },
  // the same rule as isDue in the guard
  async due(vaults, all) {
    await table()
    const now = Math.floor(Date.now() / 1000)
    const rows = (await retry(() => sql!`select * from v2_tabs where close_tx is null and vault = any(${vaults.map((v) => v.toLowerCase())}::text[]) and (expiry < ${now - REFUND_MARGIN}
      or (voucher_sig is not null and expiry > ${now} and (cumulative = amount or expiry <= ${now + (all ? 10 ** 9 : 600)}))) order by expiry limit 40`)) as Record<string, unknown>[]
    return rows.map(fromRow)
  },
}

export const tabDb = sql ? postgres : memory
