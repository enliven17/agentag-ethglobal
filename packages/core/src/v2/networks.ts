// The chains v2 can live on. Adding one means a row here and a `pnpm v2:deploy --chain <id>`.
import type { Address, Chain } from 'viem'
import { avalancheFuji, baseSepolia } from 'viem/chains'

export type Network = { chain: Chain; name: string; rpc: string; explorer: string; symbol: string }
export const NETWORKS: Record<number, Network> = {
  // sepolia.base.org is load balanced: a transaction sent to one node was sometimes never
  // propagated, and nodes disagree on the pending nonce. PublicNode has been consistent.
  [baseSepolia.id]: { chain: baseSepolia, name: 'Base Sepolia', rpc: 'https://base-sepolia-rpc.publicnode.com', explorer: 'https://sepolia.basescan.org', symbol: 'ETH' },
  [avalancheFuji.id]: { chain: avalancheFuji, name: 'Avalanche Fuji', rpc: 'https://api.avax-test.network/ext/bc/C/rpc', explorer: 'https://build.avax.network/explorer/fuji/c-chain', symbol: 'AVAX' },
}
export const DEFAULT_CHAIN = baseSepolia.id

export function networkOf(chainId: number): Network {
  const n = NETWORKS[chainId]
  if (!n) throw new Error(`v2 does not know chain ${chainId}`)
  return n
}
export const txUrl = (chainId: number, hash: string) => `${NETWORKS[chainId]?.explorer ?? ''}/tx/${hash}`

export type Deployment = { chainId: number; verifier: Address; registry: Address; vault: Address }

type Env = Record<string, string | undefined>
// Base Sepolia came first and keeps the plain names (V2_VAULT); other chains carry their id (V2_43113_VAULT)
export const envKey = (chainId: number, name: string) => (chainId === DEFAULT_CHAIN ? `V2_${name}` : `V2_${chainId}_${name}`)
export const rpcOf = (chainId: number, env: Env = process.env) => (chainId === DEFAULT_CHAIN ? env.PQ_RPC_URL : env[envKey(chainId, 'RPC_URL')]) || networkOf(chainId).rpc

export function deploymentFromEnv(env: Env = process.env, chainId: number = DEFAULT_CHAIN): Deployment | null {
  const [verifier, registry, vault] = ['VERIFIER', 'REGISTRY', 'VAULT'].map((n) => env[envKey(chainId, n)] as Address | undefined)
  return verifier && registry && vault ? { chainId, verifier, registry, vault } : null
}
export const deploymentsFromEnv = (env: Env = process.env): Deployment[] =>
  [DEFAULT_CHAIN, ...Object.keys(NETWORKS).map(Number).filter((id) => id !== DEFAULT_CHAIN)].flatMap((id) => deploymentFromEnv(env, id) ?? [])
