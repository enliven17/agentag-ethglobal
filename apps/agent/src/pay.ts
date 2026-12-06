import { wrapFetchWithPayment } from '@x402/fetch'
import { x402Client } from '@x402/core/client'
import { ExactHederaScheme } from '@x402/hedera/exact/client'
import { createClientHederaSigner, PrivateKey } from '@x402/hedera'
import { privateKeyToAccount } from 'viem/accounts'
import { agentMessage, pqKeys, pqSign } from '@agentag/core'

export type AgentKeys = {
  name: string // ENS name, e.g. shop.agentag.eth
  privateKey: `0x${string}` // one secp256k1 key is both the ENS address and the Hedera ECDSA account
  hederaId: string
  pqSeed: string // ML-DSA-65 seed, its key commitment sits on ENS
}

export type PayResult = { status: number; body: unknown; payment: unknown | null }

// Calls a paid endpoint as the agent: both signatures in the headers, x402 payment on Hedera.
export async function payOnce(keys: AgentKeys, target: URL, maxTinybars = '1000000'): Promise<PayResult> {
  const account = privateKeyToAccount(keys.privateKey)
  const signer = createClientHederaSigner(keys.hederaId, PrivateKey.fromStringECDSA(keys.privateKey.slice(2)), { network: 'hedera:testnet' })
  const client = new x402Client()
    .register('hedera:*', new ExactHederaScheme(signer))
    .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: maxTinybars }] })
  const pay = wrapFetchWithPayment(fetch, client)

  const ts = Math.floor(Date.now() / 1000).toString()
  const message = agentMessage(keys.name, 'GET', target.pathname, ts)
  const signature = await account.signMessage({ message })
  // hybrid: the same request also carries an ML-DSA-65 signature, so a quantum break of secp256k1 alone cannot forge it
  const pq = pqKeys(keys.pqSeed)
  const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')

  const res = await pay(target, {
    headers: { 'x-agent-name': keys.name, 'x-agent-sig': signature, 'x-agent-ts': ts, 'x-agent-pq-key': b64(pq.publicKey), 'x-agent-pq-sig': b64(pqSign(pq.secretKey, message)) },
  })
  const text = await res.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {}
  const receipt = res.headers.get('payment-response') ?? res.headers.get('x-payment-response')
  return { status: res.status, body, payment: receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString()) : null }
}
