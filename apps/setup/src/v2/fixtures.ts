import { mkdir, writeFile } from 'node:fs/promises'
import { v2 } from '@agentag/core'
import { hexToBytes, keccak256, toHex, type Address, type Hex } from 'viem'

const chainId = 11155111
const target: Address = '0x0000000000000000000000000000000000000001'
const nonce = 7
const merchantId = toHex(0xaa, { size: 32 })
const ownerId = toHex(0xbb, { size: 32 })
const agentId = toHex(0xcc, { size: 32 })

const fields = {
  enroll: v2.fieldsFor('enroll'),
  'merchant-enroll': v2.fieldsFor('merchant-enroll', { payTo: target, hostHash: keccak256(toHex('shop.example')) }),
  'approve-merchant': v2.fieldsFor('approve-merchant', { merchantId, active: true }),
  report: v2.fieldsFor('report', { ownerId, reasonHash: keccak256(toHex('spam')) }),
  'bind-agent': v2.fieldsFor('bind-agent', { ownerId }),
  issue: v2.fieldsFor('issue', { agentId, nameNode: toHex(0xdd, { size: 32 }), cap: 1000n, expiry: 2000000000n, merchantIds: [merchantId], sessionKey: target }),
  revoke: v2.fieldsFor('revoke', { agentId }),
  'withdraw-agent': v2.fieldsFor('withdraw-agent', { agentId, to: target, amount: 1000n }),
  pay: v2.fieldsFor('pay', { merchantId, amount: 1000n }),
  unbond: v2.fieldsFor('unbond'),
  'withdraw-bond': v2.fieldsFor('withdraw-bond', { to: target }),
  appeal: v2.fieldsFor('appeal'),
  resolve: v2.fieldsFor('resolve', { ownerId, upheld: true }),
  'approve-attester': v2.fieldsFor('approve-attester', { attesterId: toHex(0xee, { size: 32 }), active: true }),
  attest: v2.fieldsFor('attest', { ownerId, nullifier: toHex(0xff, { size: 32 }) }),
  'open-tab': v2.fieldsFor('open-tab', { merchantId, amount: 1000n, expiry: 2000000000n }),
  voucher: v2.fieldsFor('voucher', { tabId: v2.tabIdOf(agentId, 7n), cumulative: 100n }),
} satisfies Record<v2.Action, Hex>

const { publicKey, secretKey, keyId } = v2.pqKeys(`0x${'22'.repeat(32)}`)
const digest = v2.actionDigest({ chainId, target, action: 'pay', signer: keyId, nonce, fields: fields.pay })
const sig = v2.signDigest(secretKey, digest)
const badSig = hexToBytes(sig)
badSig[0] ^= 1
const pq = { alg: v2.ALG, pk: toHex(publicKey), keyId, digest, sig, badSig: toHex(badSig) }

const digests = (Object.keys(v2.ACTIONS) as v2.Action[]).map((action) => {
  const input = { action, chainId, target, signer: merchantId, nonce, fields: fields[action] }
  return { ...input, digest: v2.actionDigest(input) }
})

// Resolve from the script so the command works from any directory.
const fixtures = new URL('../../../../contracts/test/fixtures/', import.meta.url)
await mkdir(fixtures, { recursive: true })
await writeFile(new URL('pq.json', fixtures), `${JSON.stringify(pq, null, 2)}\n`)
await writeFile(new URL('digests.json', fixtures), `${JSON.stringify(digests, null, 2)}\n`)
console.log('Wrote contracts/test/fixtures/pq.json and contracts/test/fixtures/digests.json')
