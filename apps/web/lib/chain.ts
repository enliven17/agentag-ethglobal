import { createPublicClient, http, type Address } from 'viem'
import { sepolia } from 'viem/chains'

export const MANDATE = process.env.NEXT_PUBLIC_MANDATE_ADDRESS as Address
export const publicClient = createPublicClient({ chain: sepolia, transport: http(process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL) })
