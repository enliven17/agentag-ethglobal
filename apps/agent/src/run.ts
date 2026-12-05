import { wrapFetchWithPayment } from '@x402/fetch'
import { x402Client } from '@x402/core/client'
import { ExactHederaScheme } from '@x402/hedera/exact/client'
import { createClientHederaSigner, PrivateKey } from '@x402/hedera'
import { privateKeyToAccount } from 'viem/accounts'
import { agentMessage } from '@ethglobal/core'

const env = (k: string) => {
  const v = process.env[k]
  if (!v) throw new Error(`${k} is required`)
  return v
}
const KEY = env('AGENT_PRIVATE_KEY') as `0x${string}`
const NAME = env('AGENT_ENS_NAME')
const target = new URL(process.argv[2] ?? `${process.env.MERCHANT_URL ?? 'http://localhost:4021'}/signal`)

// one secp256k1 key is both the ENS address and the Hedera ECDSA account
const account = privateKeyToAccount(KEY)
const signer = createClientHederaSigner(env('AGENT_HEDERA_ID'), PrivateKey.fromStringECDSA(KEY.slice(2)), { network: 'hedera:testnet' })
const client = new x402Client()
  .register('hedera:*', new ExactHederaScheme(signer))
  .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: '1000000' }] })
const pay = wrapFetchWithPayment(fetch, client)

const ts = Math.floor(Date.now() / 1000).toString()
const signature = await account.signMessage({ message: agentMessage(NAME, 'GET', target.pathname, ts) })

console.log(`${NAME} (${account.address}) calling ${target}`)
const res = await pay(target, { headers: { 'x-agent-name': NAME, 'x-agent-sig': signature, 'x-agent-ts': ts } })
console.log(res.status, await res.text())
const receipt = res.headers.get('payment-response') ?? res.headers.get('x-payment-response')
if (receipt) console.log('payment', JSON.parse(Buffer.from(receipt, 'base64').toString()))
