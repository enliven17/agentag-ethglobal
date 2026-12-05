import 'server-only'
import { rootEnv } from './root-env'
import type { Address } from 'viem'

// local dev reads the repo-root .env; on Vercel these come from the project settings
Object.assign(process.env, rootEnv())

export function serverEnv() {
  const mandate = process.env.MANDATE_ADDRESS as Address | undefined
  const topic = process.env.HCS_TOPIC_ID
  if (!mandate || !topic) throw new Error('MANDATE_ADDRESS and HCS_TOPIC_ID must be set')
  return { mandate, topic, rpcUrl: process.env.SEPOLIA_RPC_URL, relayerKey: process.env.RELAYER_PRIVATE_KEY as `0x${string}` | undefined }
}
