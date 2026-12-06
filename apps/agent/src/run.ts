import { privateKeyToAccount } from 'viem/accounts'
import { payOnce } from './pay.ts'

const env = (k: string) => {
  const v = process.env[k]
  if (!v) throw new Error(`${k} is required`)
  return v
}
const keys = { name: env('AGENT_ENS_NAME'), privateKey: env('AGENT_PRIVATE_KEY') as `0x${string}`, hederaId: env('AGENT_HEDERA_ID'), pqSeed: env('AGENT_PQ_SEED') }
const target = new URL(process.argv[2] ?? `${process.env.MERCHANT_URL ?? 'http://localhost:4021'}/signal`)

console.log(`${keys.name} (${privateKeyToAccount(keys.privateKey).address}) calling ${target}`)
const { status, body, payment } = await payOnce(keys, target)
console.log(status, typeof body === 'string' ? body : JSON.stringify(body))
if (payment) console.log('payment', payment)
