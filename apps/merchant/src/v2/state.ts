// What the v2 routes share: the deployment, the relayer on Base Sepolia, and the merchants' keys.
// Everything is read lazily so the v1 merchant still starts when no v2 env is set.
import { v2 } from '@agentag/core'
import type { Hex } from 'viem'
import { migrate, sql, withLock } from '../db.ts'

export const BASE = process.env.MERCHANT_URL ?? 'http://localhost:4021'
export const HOST = new URL(BASE).hostname

export const enabled = () => !!v2.deploymentFromEnv()
export const deployment = () => {
  const d = v2.deploymentFromEnv()
  if (!d) throw new Error('v2 is not configured: set V2_VERIFIER, V2_REGISTRY and V2_VAULT')
  return d
}

let chainCache: v2.PqChain | null = null
export const chain = () =>
  (chainCache ??= v2.createPqChain({
    privateKey: process.env.RELAYER_PRIVATE_KEY as Hex,
    rpcUrl: process.env.PQ_RPC_URL,
    // serverless instances share one relayer, so its nonces are handed out under a Postgres lease
    lock: sql ? (fn) => withLock('relayer-pq', fn, 120_000) : undefined,
    nonces: sql ? relayerNonces : undefined,
  }))

// the next nonce the relayer will use on Base Sepolia, shared by every serverless instance; only
// read and written while the 'relayer-pq' lock is held
let nonceTable: Promise<unknown> | null = null
const relayerNonces: v2.NonceStore = {
  async get() {
    await migrate()
    nonceTable ??= sql!`create table if not exists relayer_nonces (name text primary key, next bigint not null)`
    await nonceTable
    const [row] = (await sql!`select next from relayer_nonces where name = 'relayer-pq'`) as { next: string }[]
    return row ? Number(row.next) : 0
  },
  async set(n) {
    await sql!`insert into relayer_nonces (name, next) values ('relayer-pq', ${n}) on conflict (name) do update set next = excluded.next`
  },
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

export const verify = (name: string, amount: bigint) => {
  const d = deployment()
  return v2.verifyAgentV2({ name, registry: d.registry, vault: d.vault, verifier: d.verifier, pqChainId: d.chainId, merchantId: merchant().keyId, amount, pq: chain().pub, sepoliaRpcUrl: process.env.SEPOLIA_RPC_URL })
}

export const explorer = (hash: string) => v2.txUrl(deployment().chainId, hash)
