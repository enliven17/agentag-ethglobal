// v2 on Base Sepolia (V2_CHAIN=sepolia for L1): deploys the ML-DSA-87 verifier, OwnerRegistry and MandateVault once, then runs one
// demo story with fresh owner and agent keys: bond, an enforced payment, three on-chain refusals,
// two reports, a ban that slashes the bond, and the banned owner's agent refused by the vault.
// Run: pnpm --filter setup v2:demo   (needs Base Sepolia ETH on RELAYER_PRIVATE_KEY)
// Sepolia L1 now charges ~1,550 gas per byte of contract code, so the 14.6 KB verifier no longer fits
// under its 16.7M per-transaction cap; L2 testnets still price code at 200 gas per byte.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createPublicClient, createWalletClient, formatEther, http, keccak256, namehash, parseEther, toHex, type Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { baseSepolia, sepolia } from 'viem/chains'
import { v2 } from '@agentag/core'
import { readEnv, setEnv } from '../env.ts'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const artifact = (path: string) => JSON.parse(readFileSync(`${ROOT}contracts/out/${path}.json`, 'utf8')) as { abi: Abi; bytecode: { object: Hex } }
// our adapter shares its name with the library's own MLDSAVerifier, so forge keeps it under out/v2/
const A = {
  factory: artifact('MLDSAKeyFactory.sol/MLDSAKeyFactory'),
  verifier: artifact('v2/MLDSAVerifier.sol/MLDSAVerifier'),
  registry: artifact('OwnerRegistry.sol/OwnerRegistry'),
  vault: artifact('MandateVault.sol/MandateVault'),
}

let env = readEnv()
const save = (v: Record<string, string>) => (setEnv(v), (env = readEnv()))
const account = privateKeyToAccount(env.RELAYER_PRIVATE_KEY as Hex)
const chain = env.V2_CHAIN === 'sepolia' ? sepolia : baseSepolia
const rpcUrl = chain.id === sepolia.id ? env.SEPOLIA_RPC_URL : env.BASE_SEPOLIA_RPC_URL || 'https://sepolia.base.org'
const transport = http(rpcUrl || undefined, { timeout: 60_000, retryCount: 3 })
const pub = createPublicClient({ chain, transport })
const wallet = createWalletClient({ chain, transport, account })
const explorer = chain.id === sepolia.id ? 'https://sepolia.etherscan.io' : 'https://sepolia.basescan.org'
const etherscan = (h: string) => `${explorer}/tx/${h}`
const log = (s: string) => console.log(`  ${s}`)
const step = (s: string) => console.log(`\n${s}`)
const proof: { step: string; tx?: string; refused?: string }[] = []

const MIN_BOND = parseEther('0.001')
const MERCHANT_BOND = parseEther('0.002')

async function send(address: Address, abi: Abi, functionName: string, args: readonly unknown[], value?: bigint, gas = 8_000_000n) {
  for (let i = 0; ; i++) {
    try {
      const hash = await wallet.writeContract({ address, abi, functionName, args, value, gas } as never)
      const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 })
      if (r.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`)
      return hash
    } catch (e) {
      if (i >= 2 || /reverted/.test(String(e))) throw e
      await new Promise((r) => setTimeout(r, 5000))
    }
  }
}

// a refusal is the contract's own custom error from a simulated call: nothing is sent, nothing moves
async function refusal(address: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
  try {
    await pub.simulateContract({ account, address, abi, functionName, args, gas: 8_000_000n } as never)
    return null
  } catch (e) {
    const err = e as { cause?: { data?: { errorName?: string } }; shortMessage?: string }
    return err.cause?.data?.errorName ?? err.shortMessage ?? 'reverted'
  }
}

async function deploy(name: keyof typeof A, args: readonly unknown[] = []) {
  const hash = await wallet.deployContract({ abi: A[name].abi, bytecode: A[name].bytecode.object, args, gas: 15_000_000n } as never)
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 })
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`deploy ${name} failed: ${hash}`)
  return r.contractAddress
}

// key registration is three transactions of up to ~9.7M gas each (decision 0001)
async function registerKey(verifier: Address, publicKey: Uint8Array, label: string) {
  const keyId = v2.keyIdOf(publicKey)
  if (await pub.readContract({ address: verifier, abi: A.verifier.abi, functionName: 'isRegistered', args: [keyId] })) return keyId
  for (let part = 0n; part < 3n; part++) await send(verifier, A.verifier.abi, 'register', [toHex(publicKey), part], undefined, 12_000_000n)
  log(`${label} key registered (ML-DSA-87, ${keyId.slice(0, 10)}…)`)
  return keyId
}

const chainId = chain.id
const sign = (secretKey: Uint8Array, target: Address, action: v2.Action, signer: Hex, nonce: bigint, fields: Hex) =>
  v2.signDigest(secretKey, v2.actionDigest({ chainId, target, action, signer, nonce, fields }))

step('Balances')
log(`${chain.name}, ${account.address}: ${formatEther(await pub.getBalance({ address: account.address }))} ETH`)

step('Contracts (deployed once, kept in .env)')
if (!env.GOVERNOR_PQ_SEED) save({ GOVERNOR_PQ_SEED: randomBytes(32).toString('hex'), MERCHANT1_PQ_SEED: randomBytes(32).toString('hex'), MERCHANT2_PQ_SEED: randomBytes(32).toString('hex') })
const governor = v2.pqKeys(env.GOVERNOR_PQ_SEED)
if (!env.V2_FACTORY) save({ V2_FACTORY: await deploy('factory') })
if (!env.V2_VERIFIER) save({ V2_VERIFIER: await deploy('verifier', [env.V2_FACTORY]) })
if (!env.V2_REGISTRY) save({ V2_REGISTRY: await deploy('registry', [env.V2_VERIFIER, governor.keyId, MIN_BOND, MERCHANT_BOND, 2]) })
if (!env.V2_VAULT) save({ V2_VAULT: await deploy('vault', [env.V2_VERIFIER, env.V2_REGISTRY]) })
const verifier = env.V2_VERIFIER as Address
const registry = env.V2_REGISTRY as Address
const vault = env.V2_VAULT as Address
log(`verifier ${verifier}\n  registry ${registry}\n  vault    ${vault}`)

step('Merchants: bonded, approved by the governor (ML-DSA-87 signatures)')
await registerKey(verifier, governor.publicKey, 'governor')
const merchants = [v2.pqKeys(env.MERCHANT1_PQ_SEED), v2.pqKeys(env.MERCHANT2_PQ_SEED)]
for (const [i, m] of merchants.entries()) {
  await registerKey(verifier, m.publicKey, `merchant ${i + 1}`)
  if (await pub.readContract({ address: registry, abi: A.registry.abi, functionName: 'isActiveMerchant', args: [m.keyId] })) continue
  const hostHash = keccak256(toHex(i === 0 ? 'agentag-merchant.vercel.app' : 'second-merchant.example'))
  const known = (await pub.readContract({ address: registry, abi: A.registry.abi, functionName: 'merchantPayTo', args: [m.keyId] })) as Address
  if (known === '0x0000000000000000000000000000000000000000') {
    const fields = v2.fieldsFor('merchant-enroll', { payTo: account.address, hostHash })
    await send(registry, A.registry.abi, 'enrollMerchant', [m.keyId, account.address, hostHash, sign(m.secretKey, registry, 'merchant-enroll', m.keyId, 0n, fields)], MERCHANT_BOND)
  }
  const gNonce = (await pub.readContract({ address: registry, abi: A.registry.abi, functionName: 'nonces', args: [governor.keyId] })) as bigint
  const fields = v2.fieldsFor('approve-merchant', { merchantId: m.keyId, active: true })
  await send(registry, A.registry.abi, 'approveMerchant', [m.keyId, true, sign(governor.secretKey, registry, 'approve-merchant', governor.keyId, gNonce, fields)])
  log(`merchant ${i + 1} bonded and approved`)
}
const [m1, m2] = merchants

step('A new owner posts a bond (its key is ML-DSA-87, not a passkey curve)')
const owner = v2.pqKeys(randomBytes(32).toString('hex'))
const agent = v2.pqKeys(randomBytes(32).toString('hex'))
await registerKey(verifier, owner.publicKey, 'owner')
await registerKey(verifier, agent.publicKey, 'agent')
const enrollTx = await send(registry, A.registry.abi, 'enroll', [owner.keyId, sign(owner.secretKey, registry, 'enroll', owner.keyId, 0n, '0x')], MIN_BOND)
proof.push({ step: 'Owner enrolls with a 0.001 ETH bond', tx: etherscan(enrollTx) })
log(`owner ${owner.keyId.slice(0, 10)}… enrolled: ${etherscan(enrollTx)}`)

step('The agent consents to its owner, the owner signs a mandate, the agent is funded')
await send(vault, A.vault.abi, 'bindAgent', [agent.keyId, owner.keyId, sign(agent.secretKey, vault, 'bind-agent', agent.keyId, 0n, v2.fieldsFor('bind-agent', { ownerId: owner.keyId }))])
const cap = parseEther('0.0005')
const expiry = BigInt(Math.floor(Date.now() / 1000) + 86400)
const nameNode = namehash('shop.agentag.eth')
const issueFields = v2.fieldsFor('issue', { agentId: agent.keyId, nameNode, cap, expiry, merchantIds: [m1.keyId] })
const issueTx = await send(vault, A.vault.abi, 'issue', [owner.keyId, agent.keyId, nameNode, cap, expiry, [m1.keyId], sign(owner.secretKey, vault, 'issue', owner.keyId, 0n, issueFields)])
proof.push({ step: 'Owner signs a mandate: 0.0005 ETH cap, merchant 1 only', tx: etherscan(issueTx) })
await send(vault, A.vault.abi, 'deposit', [agent.keyId], parseEther('0.001'))
log(`mandate: ${etherscan(issueTx)}`)

const payArgs = (merchantId: Hex, amount: bigint, nonce: bigint) =>
  [agent.keyId, merchantId, amount, nonce, sign(agent.secretKey, vault, 'pay', agent.keyId, nonce, v2.fieldsFor('pay', { merchantId, amount }))] as const

step('Payments the vault enforces on-chain')
const payTx = await send(vault, A.vault.abi, 'pay', payArgs(m1.keyId, parseEther('0.0002'), 1n))
proof.push({ step: 'Agent pays merchant 1 inside its mandate', tx: etherscan(payTx) })
log(`paid merchant 1: ${etherscan(payTx)}`)
for (const [label, args] of [
  ['to a merchant outside the mandate', payArgs(m2.keyId, parseEther('0.0001'), 2n)],
  ['over the cap', payArgs(m1.keyId, parseEther('0.0004'), 3n)],
  ['replaying the same signed payment', payArgs(m1.keyId, parseEther('0.0002'), 1n)],
] as const) {
  const why = await refusal(vault, A.vault.abi, 'pay', args)
  proof.push({ step: `Payment ${label}`, refused: why ?? 'NOT REFUSED' })
  log(`${label}: ${why ? `refused, ${why}` : 'NOT refused'}`)
}

step('Two approved merchants report the owner: banned, bond slashed')
for (const [i, m] of merchants.entries()) {
  const nonce = (await pub.readContract({ address: registry, abi: A.registry.abi, functionName: 'nonces', args: [m.keyId] })) as bigint
  const reasonHash = keccak256(toHex('demo: charged back after delivery'))
  const tx = await send(registry, A.registry.abi, 'report', [m.keyId, owner.keyId, reasonHash, sign(m.secretKey, registry, 'report', m.keyId, nonce, v2.fieldsFor('report', { ownerId: owner.keyId, reasonHash }))])
  proof.push({ step: `Merchant ${i + 1} reports the owner${i === 1 ? ': banned, bond slashed' : ''}`, tx: etherscan(tx) })
  log(`report ${i + 1}: ${etherscan(tx)}`)
}
const status = (await pub.readContract({ address: registry, abi: A.registry.abi, functionName: 'statusOf', args: [owner.keyId] })) as number
log(`owner status: ${['None', 'Active', 'Banned'][status]}`)
const after = await refusal(vault, A.vault.abi, 'pay', payArgs(m1.keyId, parseEther('0.0001'), 4n))
proof.push({ step: "The banned owner's agent tries to pay inside its mandate", refused: after ?? 'NOT REFUSED' })
log(`banned owner's agent pays: ${after ? `refused, ${after}` : 'NOT refused'}`)

const out = { at: new Date().toISOString(), chain: chain.name, chainId, explorer, verifier, registry, vault, owner: owner.keyId, agent: agent.keyId, merchants: [m1.keyId, m2.keyId], ownerStatus: ['None', 'Active', 'Banned'][status], proof }
writeFileSync(`${ROOT}docs/v2-demo-run.json`, `${JSON.stringify(out, null, 2)}\n`)
console.log(`\nWrote docs/v2-demo-run.json. All refusals happened in the vault, before any money moved.`)
