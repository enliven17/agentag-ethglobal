// verifyAgentV2: the v2 check, run by a merchant before it accepts a tab. ENS (Sepolia) says which
// ML-DSA-87 key and which vault speak for a name; the vault and registry (on any chain in networks.ts) say what the
// agent may spend and whether its owner is in good standing. v1's verifyAgent is unchanged.
import { createPublicClient, formatEther, http, namehash, type Address, type Hex, type PublicClient } from 'viem'
import { sepolia } from 'viem/chains'
import { normalize } from 'viem/ens'
import { KEYS, UNIVERSAL_RESOLVER } from '../config.ts'
import type { Check } from '../verify.ts'
import { mandateVaultAbi, pqVerifierAbi } from './abi.ts'
import { DEFAULT_CHAIN, networkOf, readTransport, type Deployment } from './networks.ts'
import { ALG, parseCommit } from './pq.ts'
import { readMandate, readOwner, type MandateView, type OwnerView } from './read.ts'

export const V2_KEYS = {
  vault: 'agent-vault', // eip155:<chainId>:<vault address>
  // the owner binding on the agent name itself, for agents whose parent already speaks for a v1 owner
  ownerV2: 'agent-owner-v2',
} as const

export const vaultRecord = (chainId: number, vault: Address) => `eip155:${chainId}:${vault.toLowerCase()}`

export type VerifyV2Input = {
  name: string
  registry: Address
  vault: Address
  verifier: Address
  pqChainId?: number
  merchantId?: Hex
  amount?: bigint
  ens?: PublicClient
  pq?: PublicClient
  sepoliaRpcUrl?: string
  pqRpcUrl?: string
  // the same registry on other chains: a ban there counts here, or changing chains would erase it
  elsewhere?: { deployment: Deployment; pub: PublicClient }[]
  now?: number
}

export type VerdictV2 = {
  name: string
  parent: string
  agentId: Hex | null
  ownerId: Hex | null
  alg: string | null
  context: string | null
  owner: OwnerView | null
  mandate: MandateView | null
  checks: Check[]
  allowed: boolean
}

export async function verifyAgentV2(i: VerifyV2Input): Promise<VerdictV2> {
  const pqChainId = i.pqChainId ?? DEFAULT_CHAIN
  const network = networkOf(pqChainId)
  const ens = i.ens ?? (createPublicClient({ chain: sepolia, transport: http(i.sepoliaRpcUrl) }) as PublicClient)
  const pq = i.pq ?? (createPublicClient({ chain: network.chain, transport: readTransport(pqChainId, i.pqRpcUrl) }) as PublicClient)
  const name = normalize(i.name)
  const parent = name.split('.').slice(1).join('.')
  const text = (n: string, key: string) => ens.getEnsText({ name: n, key, universalResolverAddress: UNIVERSAL_RESOLVER }).catch(() => null)
  const now = i.now ?? Math.floor(Date.now() / 1000)

  const [commitRaw, vaultRaw, parentOwner, ownOwner, context] = await Promise.all([
    text(name, KEYS.pq),
    text(name, V2_KEYS.vault),
    text(parent, KEYS.owner),
    text(name, V2_KEYS.ownerV2),
    text(name, KEYS.context),
  ])
  const commit = parseCommit(commitRaw)
  // the vault's agentId is the keyId of the agent's ML-DSA-87 key
  const agentId = commit?.alg === ALG ? commit.keyId : null
  const registered = agentId
    ? await pq.readContract({ address: i.verifier, abi: pqVerifierAbi, functionName: 'isRegistered', args: [agentId] }).catch(() => false)
    : false
  const mandate = agentId ? await readMandate(pq, i.vault, agentId).catch(() => null) : null
  const ownerId = mandate?.ownerId ?? null
  const owner = ownerId ? await readOwner(pq, i.registry, ownerId).catch(() => null) : null
  const allowedMerchant = agentId && i.merchantId
    ? await pq.readContract({ address: i.vault, abi: mandateVaultAbi, functionName: 'isAllowed', args: [agentId, i.merchantId] }).catch(() => false)
    : false

  // null when a registry can't be read: then a ban can't be ruled out, so the check fails
  const others = ownerId && i.elsewhere?.length
    ? await Promise.all(i.elsewhere.map(async (e) => ({ name: networkOf(e.deployment.chainId).name, status: await readOwner(e.pub, e.deployment.registry, ownerId).then((o) => o.status, () => null) })))
    : []

  const amount = i.amount ?? 0n
  const same = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
  const bound = !!mandate && mandate.nameNode === namehash(name) && (same(parentOwner, ownerId) || same(ownOwner, ownerId))
  const left = mandate ? mandate.cap - mandate.spent : 0n
  const tierLeft = owner ? owner.dailyLimit - owner.spentToday : 0n

  const checks: Check[] = [
    { id: 'name', ok: !!commitRaw && !!vaultRaw, label: 'Name publishes a post-quantum key and a vault', detail: commitRaw ?? 'no agent-pq-key record' },
    { id: 'key', ok: !!agentId && registered, label: 'ML-DSA-87 key is registered on-chain', detail: agentId ? `${agentId.slice(0, 10)}…` : commit ? `alg ${commit.alg} is not ${ALG}` : undefined },
    { id: 'vault', ok: same(vaultRaw, vaultRecord(pqChainId, i.vault)), label: 'Its vault is the one this merchant trusts', detail: vaultRaw ?? undefined },
    { id: 'binding', ok: bound, label: 'The owner who signed the mandate vouches for this name', detail: mandate && mandate.nameNode !== namehash(name) ? 'mandate was signed for another name' : undefined },
    { id: 'mandate', ok: !!mandate && !mandate.revoked && mandate.expiry > now, label: 'Mandate is active', detail: mandate ? (mandate.revoked ? 'revoked' : new Date(mandate.expiry * 1000).toISOString()) : 'no mandate in the vault' },
  ]
  if (i.merchantId) checks.push({ id: 'merchant', ok: allowedMerchant, label: 'This merchant is on the mandate' })
  checks.push(
    { id: 'budget', ok: !!mandate && left >= amount && mandate.balance >= amount, label: 'Cap and vault balance cover the payment', detail: mandate ? `${formatEther(left)} ${network.symbol} left of the cap, ${formatEther(mandate.balance)} ${network.symbol} in the vault` : undefined },
    {
      id: 'owner',
      ok: owner?.status === 'Active',
      label: 'Owner is bonded and in good standing',
      detail: owner ? (owner.status === 'PendingBan' ? `ban pending until ${new Date(owner.banAt * 1000).toISOString()}` : `${owner.status}, bond ${formatEther(owner.bond)} ${network.symbol}`) : undefined,
    },
    { id: 'tier', ok: !!owner && tierLeft >= amount, label: 'Within the owner\'s daily trust limit', detail: owner ? `tier ${owner.tier}, ${formatEther(tierLeft > 0n ? tierLeft : 0n)} ${network.symbol} left today` : undefined },
  )

  if (i.elsewhere?.length) {
    const bad = others.filter((o) => o.status === null || o.status === 'PendingBan' || o.status === 'Appealed' || o.status === 'Banned')
    checks.push({ id: 'elsewhere', ok: !!ownerId && !bad.length, label: 'Owner is not banned on another chain', detail: bad.length ? bad.map((o) => `${o.name}: ${o.status ?? 'registry unreachable'}`).join(', ') : others.map((o) => o.name).join(', ') || undefined })
  }

  return { name, parent, agentId, ownerId, alg: commit?.alg ?? null, context, owner, mandate, checks, allowed: checks.every((c) => c.ok || c.optional) }
}
