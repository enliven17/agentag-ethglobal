import { MIRROR_NODE } from './config.ts'

// Messages on the HCS reputation topic. Receipts and reports are keyed by the
// passkey owner id, so a fresh agent wallet inherits its owner's record.
export type Receipt = { v: 1; kind: 'receipt'; owner: string; agent: string; name: string; host: string; amount: string; tx?: string }
export type Report = { v: 1; kind: 'report'; owner: string; agent: string; name: string; host: string; reason: string }
export type Entry = (Receipt | Report) & { reporter: string; at: string; seq: number }

// a ban needs reports from this many distinct trusted merchant accounts
export const BAN_THRESHOLD = 2

// The topic is public: any Hedera account can submit to it. Only receipts and reports from these
// merchant accounts count, so two throwaway accounts cannot ban an owner or fill an agent's spend.
// Override with TRUSTED_REPORTERS (comma separated account ids).
export const DEFAULT_TRUSTED_REPORTERS = ['0.0.11746372', '0.0.11759049'] as const

export function trustedReporters(raw?: string | null): string[] {
  const list = (raw ?? '').split(',').map((s) => s.trim()).filter((s) => /^\d+\.\d+\.\d+$/.test(s))
  return list.length ? list : [...DEFAULT_TRUSTED_REPORTERS]
}

export type Reputation = {
  receipts: number
  spent: bigint // by this agent under its current mandate
  reports: Entry[]
  reporters: number
  banned: boolean
  history: Entry[]
}

export function summarize(entries: Entry[], owner: string, agent: string, since = 0, trusted?: readonly string[]): Reputation {
  // omitted: count every entry (unit tests, tools); given, even empty: count only those accounts
  const allowed = trusted ? new Set(trusted) : null
  const mine = entries.filter((e) => e.owner?.toLowerCase() === owner.toLowerCase() && (!allowed || allowed.has(e.reporter)))
  const receipts = mine.filter((e) => e.kind === 'receipt')
  const reports = mine.filter((e) => e.kind === 'report')
  const spent = receipts
    .filter((e) => e.agent.toLowerCase() === agent.toLowerCase() && Number(e.at) >= since)
    .reduce((sum, e) => sum + BigInt((e as Receipt).amount), 0n)
  const reporters = new Set(reports.map((e) => e.reporter)).size
  return { receipts: receipts.length, spent, reports, reporters, banned: reporters >= BAN_THRESHOLD, history: mine }
}

export function parseMessage(m: { message: string; payer_account_id: string; consensus_timestamp: string; sequence_number: number }): Entry | null {
  try {
    const body = JSON.parse(Buffer.from(m.message, 'base64').toString('utf8'))
    if (body?.v !== 1 || (body.kind !== 'receipt' && body.kind !== 'report') || typeof body.owner !== 'string') return null
    return { ...body, reporter: m.payer_account_id, at: m.consensus_timestamp.split('.')[0], seq: m.sequence_number }
  } catch {
    return null
  }
}

export async function readTopic(topicId: string, mirror = MIRROR_NODE, afterSeq = 0): Promise<Entry[]> {
  const entries: Entry[] = []
  let next: string | null = `/api/v1/topics/${topicId}/messages?limit=100&order=asc${afterSeq ? `&sequencenumber=gt:${afterSeq}` : ''}`
  for (let page = 0; next && page < 200; page++) {
    const res = await fetch(mirror + next)
    if (!res.ok) throw new Error(`mirror node ${res.status} for topic ${topicId}`)
    const data = (await res.json()) as { messages: Parameters<typeof parseMessage>[0][]; links?: { next?: string | null } }
    for (const m of data.messages) {
      const e = parseMessage(m)
      if (e) entries.push(e)
    }
    next = data.links?.next ?? null
  }
  // a partial history would undercount spend and reports: refuse to decide on it
  if (next) throw new Error(`topic ${topicId} has more messages than one read covers`)
  return entries
}

// EVM alias of a Hedera account, used to tie the x402 payer to the agent's ENS address
export async function hederaEvmAddress(accountId: string, mirror = MIRROR_NODE): Promise<string | null> {
  const res = await fetch(`${mirror}/api/v1/accounts/${accountId}`)
  if (!res.ok) return null
  const data = (await res.json()) as { evm_address?: string }
  return data.evm_address?.toLowerCase() ?? null
}
