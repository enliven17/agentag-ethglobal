// What the v2 routes share: the deployments, the relayer on each chain, and the merchants' keys.
// Everything is read lazily so the v1 merchant still starts when no v2 env is set.
import { v2 } from '@agentag/core'
import type { Hex } from 'viem'
import { sql, withLock } from '../db.ts'

export const BASE = process.env.MERCHANT_URL ?? 'http://localhost:4021'
export const HOST = new URL(BASE).hostname

const deployments = () => v2.deploymentsFromEnv()
export const enabled = () => deployments().length > 0
// Base Sepolia when it is configured, otherwise the first chain that is
export const chainIds = () => deployments().map((d) => d.chainId)
export const deployment = (chainId: number = chainIds()[0]) => {
  const d = deployments().find((x) => x.chainId === chainId)
  if (!d) throw new Error(chainId ? `v2 is not configured on chain ${chainId}` : 'v2 is not configured: set V2_VERIFIER, V2_REGISTRY and V2_VAULT')
  return d
}
// a chain named by a caller: null when this merchant isn't on it
export const chainFrom = (v: unknown): number | null => {
  if (v === undefined || v === null || v === '') return deployment().chainId
  const id = Number(String(v).replace(/^eip155:/, ''))
  return chainIds().includes(id) ? id : null
}

// tests swap the chain and the ENS check for fakes
type Verify = (name: string, amount: bigint, chainId?: number) => Promise<v2.VerdictV2>
let fakeVerify: Verify | null = null
export function setForTests(fakes: { chain: v2.PqChain; verify: Verify }) {
  for (const id of chainIds()) chains.set(id, fakes.chain)
  fakeVerify = fakes.verify
}

const chains = new Map<number, v2.PqChain>()
export function chain(chainId: number = deployment().chainId): v2.PqChain {
  let c = chains.get(chainId)
  if (!c) {
    // serverless instances share one relayer, so its nonces on each chain are handed out under a Postgres lease
    const lockName = chainId === v2.DEFAULT_CHAIN ? 'relayer-pq' : `relayer-pq-${chainId}`
    c = v2.createPqChain({
      privateKey: process.env.RELAYER_PRIVATE_KEY as Hex,
      chainId,
      rpcUrl: v2.rpcOf(chainId),
      lock: sql ? (fn) => withLock(lockName, fn, 120_000) : undefined,
    })
    chains.set(chainId, c)
  }
  return c
}

const keysCache = new Map<string, ReturnType<typeof v2.pqKeys>>()
const keysOf = (envKey: string) => {
  const seed = process.env[envKey]
  if (!seed) throw new Error(`${envKey} is required for v2`)
  if (!keysCache.has(envKey)) keysCache.set(envKey, v2.pqKeys(seed))
  return keysCache.get(envKey)!
}
// merchant 1 is this merchant; merchant 2 is the second reporter the lab uses
export const merchant = () => keysOf('MERCHANT1_PQ_SEED')
export const secondMerchant = () => keysOf('MERCHANT2_PQ_SEED')

export const verify: Verify = (name, amount, chainId = deployment().chainId) => {
  if (fakeVerify) return fakeVerify(name, amount, chainId)
  const d = deployment(chainId)
  const elsewhere = deployments().filter((x) => x.chainId !== chainId).map((x) => ({ deployment: x, pub: chain(x.chainId).pub }))
  return v2.verifyAgentV2({ name, registry: d.registry, vault: d.vault, verifier: d.verifier, pqChainId: d.chainId, merchantId: merchant().keyId, amount, pq: chain(chainId).pub, sepoliaRpcUrl: process.env.SEPOLIA_RPC_URL, elsewhere })
}

export const explorer = (hash: string, chainId: number = deployment().chainId) => v2.txUrl(chainId, hash)
