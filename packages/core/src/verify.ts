import { createPublicClient, formatUnits, http, type Address, type PublicClient } from 'viem'
import { normalize } from 'viem/ens'
import { chain, KEYS, UNIVERSAL_RESOLVER } from './config.ts'
import { mandateAbi } from './mandate.ts'
import { PQ_ALG } from './pq.ts'
import { checkIdentity, type Identity } from './identity.ts'
import { HEDERA_TESTNET, assetLabel, decodePaymentPreference, delegatedTextKeys, readData, readOwnedAccounts, resolverOf, type Asset, type OwnedAccount } from './ensip.ts'
import { readTopic, summarize, trustedReporters, type Entry, type Reputation } from './reputation.ts'
import { ownerTrust, type Trust, type TrustPolicy } from './trust.ts'

// optional checks are shown but do not decide whether the agent is allowed
export type Check = { id: string; ok: boolean; label: string; detail?: string; optional?: boolean }

export type Verdict = {
  name: string
  parent: string
  address: Address | null
  context: string | null
  status: string | null // agent-status, written by the agent itself
  endpoint: string | null
  pq: string | null // post-quantum key commitment from ENS
  owner: string | null
  mandate: { cap: bigint; expiry: number; revoked: boolean; scope: string[] } | null
  reputation: Reputation | null
  trust: Trust | null
  identity: Identity | null
  payments: (Asset & { label: string })[] | null // ENSIP-31: how this agent prefers to be paid
  accounts: OwnedAccount[] // ENSIP-28: accounts the agent operates, each with signed consent
  delegation: { resolver: string; keys: string[] } | null // records the owner lets the agent edit itself
  checks: Check[]
  allowed: boolean
}

export type VerifyInput = {
  name: string
  mandateAddress: Address
  topicId: string
  host?: string // where the agent is paying
  amount?: bigint // what it is about to pay
  client?: PublicClient
  rpcUrl?: string
  entries?: Entry[] // pass a cached topic read to skip the mirror node
  trusted?: string[] // merchant accounts whose receipts and reports count; defaults to trustedReporters()
  trustPolicy?: TrustPolicy | null
}

const ZERO = `0x${'0'.repeat(64)}`

// text records an owner may hand to its agent to keep up to date itself
export const DELEGABLE_KEYS = ['agent-status', 'agent-context']

// the bare hostname of whatever a caller passes: host, host:port or a full URL
export const hostOf = (host: string) => host.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '')

export function inScope(scope: string[], host?: string) {
  if (!scope.length || !host) return true
  const h = hostOf(host)
  return scope.some((s) => h === s || h.endsWith(`.${s}`))
}

export async function verifyAgent(input: VerifyInput): Promise<Verdict> {
  const client = input.client ?? createPublicClient({ chain, transport: http(input.rpcUrl) })
  const name = normalize(input.name)
  const parent = name.split('.').slice(1).join('.')
  const ens = { universalResolverAddress: UNIVERSAL_RESOLVER }
  const text = (n: string, key: string) => client.getEnsText({ name: n, key, ...ens }).catch(() => null)

  const [address, context, endpoint, linkedOwner, pq, agentId, status] = await Promise.all([
    client.getEnsAddress({ name, ...ens }).catch(() => null),
    text(name, KEYS.context),
    text(name, KEYS.web),
    text(parent, KEYS.owner),
    text(name, KEYS.pq),
    text(name, KEYS.erc8004),
    text(name, KEYS.status),
  ])
  const [identity, paymentRaw, accounts, resolver] = await Promise.all([
    checkIdentity(client, name, agentId, text).catch(() => null),
    readData(client, name, 'payment-preference'),
    readOwnedAccounts(client, name).catch(() => []),
    resolverOf(client, name),
  ])
  const payments = decodePaymentPreference(paymentRaw)?.map((a) => ({ ...a, label: assetLabel(a) })) ?? null
  const keys = address && resolver ? await delegatedTextKeys(client, resolver, address, DELEGABLE_KEYS) : []
  const delegation = resolver && keys.length ? { resolver, keys } : null

  const raw = address
    ? await client.readContract({ address: input.mandateAddress, abi: mandateAbi, functionName: 'mandateOf', args: [address] })
    : null
  const owner = raw && raw.owner !== ZERO ? raw.owner : null
  const mandate = owner && raw
    ? { cap: raw.cap, expiry: Number(raw.expiry), revoked: raw.revoked, scope: raw.scope.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) }
    : null

  const entries = owner ? (input.entries ?? (await readTopic(input.topicId))) : []
  const trusted = input.trusted ?? trustedReporters(globalThis.process?.env?.TRUSTED_REPORTERS)
  const reputation = owner && address ? summarize(entries, owner, address, 0, trusted) : null

  const now = Math.floor(Date.now() / 1000)
  const trust = owner ? ownerTrust(entries, owner, reputation?.banned ?? false, now, input.trustPolicy ?? undefined, trusted) : null
  const remaining = mandate && reputation ? mandate.cap - reputation.spent : 0n
  const checks: Check[] = [
    { id: 'name', ok: !!address, label: 'Name resolves to an agent wallet', detail: address ?? undefined },
    { id: 'owner', ok: !!owner && linkedOwner?.toLowerCase() === owner.toLowerCase(), label: `Owner ${parent} vouches for this agent` },
    { id: 'mandate', ok: !!mandate && !mandate.revoked && mandate.expiry > now, label: 'Mandate is active', detail: mandate ? new Date(mandate.expiry * 1000).toISOString() : undefined },
    { id: 'scope', ok: !!mandate && inScope(mandate.scope, input.host), label: input.host ? `Allowed to pay ${input.host}` : 'Scope' },
    { id: 'budget', ok: !!mandate && (input.amount ?? 0n) <= remaining, label: 'Within spending cap', detail: `${remaining} left` },
    { id: 'quantum', ok: !!pq?.startsWith(`${PQ_ALG}:`), label: 'Publishes a post-quantum signing key', detail: pq ?? undefined },
    { id: 'record', ok: !!reputation && !reputation.banned, label: 'Owner record is clean', detail: reputation ? `${reputation.receipts} payments, ${reputation.reporters} reporters` : undefined },
    { id: 'identity', ok: !!identity?.linked, label: 'Listed in the ERC-8004 agent registry', detail: identity?.detail ?? 'no agent-erc8004-id record', optional: true },
    {
      id: 'accounts',
      // the account that pays over x402 is the agent's Hedera account, so its consent must be for Hedera
      ok: !!address && accounts.some((a) => a.valid && a.chainId === HEDERA_TESTNET && a.account.toLowerCase() === address.toLowerCase()),
      label: 'Its payment account signed consent on ENS (ENSIP-28)',
      detail: accounts.length ? accounts.map((a) => `${a.account.slice(0, 6)}…${a.account.slice(-4)} on chain ${a.chainId}: ${a.detail}`).join('; ') : 'no accounts listed',
      optional: true,
    },
  ]

  if (input.trustPolicy) {
    checks.push({
      id: 'trust',
      ok: trust?.tier === 'established' || (trust?.tier === 'new' && (input.amount ?? 0n) <= (trust.remainingToday ?? 0n)),
      label: trust?.tier === 'established' ? 'Established owner' : trust?.tier === 'new' ? 'New owner within its starter limit' : trust?.tier === 'banned' ? 'Banned owner' : 'No owner record',
      detail: trust ? `${trust.receipts} clean payments${trust.remainingToday === null ? '' : `, ${formatUnits(trust.remainingToday, 8)} HBAR left today`}` : undefined,
    })
  }

  return { name, parent, address, context, status, endpoint, pq, owner, mandate, reputation, trust, identity, payments, accounts, delegation, checks, allowed: checks.every((c) => c.ok || c.optional) }
}

// What an agent signs with its wallet key on every request, so a name cannot be borrowed
export const agentMessage = (name: string, method: string, path: string, ts: string | number) =>
  `agentag agent request\n${name}\n${method.toUpperCase()} ${path}\n${ts}`

export const toJSON = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x))
