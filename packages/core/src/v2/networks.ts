// The chains v2 can live on. Adding one means a row here and a `pnpm v2:deploy --chain <id>`.
import { fallback, formatUnits, http, type Address, type Chain, type Transport } from 'viem'
import { avalancheFuji, baseSepolia } from 'viem/chains'

export type Network = { chain: Chain; name: string; rpc: string; backups: string[]; explorer: string; usdc: Address; gas: string }
export const NETWORKS: Record<number, Network> = {
  // sepolia.base.org is load balanced: a transaction sent to one node was sometimes never
  // propagated, and nodes disagree on the pending nonce. PublicNode has been consistent.
  [baseSepolia.id]: { chain: baseSepolia, name: 'Base Sepolia', rpc: 'https://base-sepolia-rpc.publicnode.com', backups: ['https://base-sepolia.gateway.tenderly.co', 'https://base-sepolia.drpc.org'], explorer: 'https://sepolia.basescan.org', usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e', gas: 'ETH' },
  [avalancheFuji.id]: { chain: avalancheFuji, name: 'Avalanche Fuji', rpc: 'https://api.avax-test.network/ext/bc/C/rpc', backups: ['https://avalanche-fuji-c-chain-rpc.publicnode.com', 'https://avalanche-fuji.drpc.org'], explorer: 'https://build.avax.network/explorer/fuji/c-chain', usdc: '0x5425890298aed601595a70AB815c96711a31Bc65', gas: 'AVAX' },
}
// every v2 amount is USDC in its smallest unit, the same on every chain
export const SYMBOL = 'USDC'
export const DECIMALS = 6
export const usdc = (amount: bigint) => formatUnits(amount, DECIMALS)

export const DEFAULT_CHAIN = baseSepolia.id

export function networkOf(chainId: number): Network {
  const n = NETWORKS[chainId]
  if (!n) throw new Error(`v2 does not know chain ${chainId}`)
  return n
}
// For reads: the backups answer when the first RPC doesn't. A merchant on several chains asks all of
// them about an owner, so one chain's RPC going down must not stop payments on the others.
// An RPC the operator chose is used alone.
export function readTransport(chainId: number, chosen?: string): Transport {
  const n = networkOf(chainId)
  const urls = chosen && chosen !== n.rpc ? [chosen] : [n.rpc, ...n.backups]
  return fallback(urls.map((u) => http(u, { timeout: 12_000, retryCount: 1 })))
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

// Where agentag runs, for merchants that install the guard. The first is the default chain.
export const DEPLOYMENTS: Deployment[] = [
  { chainId: 84532, verifier: '0x4974927d9f01364aa83cdf3efd4c86f490d0acfa', registry: '0xce9301f523394d4e99b8a3afd1ed4162484534dd', vault: '0xd3bc904a18dd162373f3bfc2a254cd55ec105190' },
  { chainId: 43113, verifier: '0x0ca4742a35d95fe25de464af5bab4d35cde3bc7c', registry: '0x07b3bc6254b9423f1a8198b92eebfc533da15b79', vault: '0xa4cc39ecdccb91e414a174fd8e0ddcf2aca4f60e' },
]
