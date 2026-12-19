import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseEventLogs, stringToHex, keccak256, zeroAddress, type Abi, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { AccountCreateTransaction, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk'
import { chain, encodePaymentPreference, HEDERA_TESTNET, KEYS, mandateAbi, pqCommit, pqKeys, resolverRolesAbi } from '@agentag/core'
import { ALL_ROLES, COIN_ETH, ENS, factoryAbi, initRegistryAbi, registryAbi, resolverAbi, dnsEncode } from 'setup/ens'
import { withLock } from './db.ts'

// On-chain bring-up for agents made on request: the ban lab and "create your own agent".
// Independent transactions go out together with consecutive nonces, so a full owner name, agent
// name and mandate take two Sepolia blocks instead of six.

const env = (k: string) => {
  const v = process.env[k]
  if (!v) throw new Error(`${k} is required`)
  return v
}

let clients: ReturnType<typeof makeClients> | null = null
function makeClients() {
  const account = privateKeyToAccount(env('RELAYER_PRIVATE_KEY') as Hex)
  const transport = http(process.env.SEPOLIA_RPC_URL)
  return { account, pub: createPublicClient({ chain, transport }), wallet: createWalletClient({ chain, transport, account }) }
}
const c = () => (clients ??= makeClients())

export const PARENT = `${process.env.ENS_PARENT_LABEL || 'agentag'}.eth`
const resolver = () => env('ENS_RESOLVER') as Address
const parentRegistry = () => env('ENS_SUBREGISTRY') as Address
const mandateAddress = () => env('MANDATE_ADDRESS') as Address

export type Call = { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Broadcasts calls with consecutive nonces under a Postgres lease, then waits for all receipts.
// Gas is estimated per call first, retrying while a lagging RPC still misses the previous round.
export async function sendRound(calls: Call[]) {
  const { pub, wallet, account } = c()
  const gas: bigint[] = []
  for (const call of calls) {
    for (let i = 0; ; i++) {
      try {
        // estimates from a lagging public RPC can come back short, and an out-of-gas name
        // registration kills a lab run; Sepolia gas is nearly free, so leave a wide margin
        const estimate = await pub.estimateContractGas({ ...call, account } as never)
        const padded = (estimate * 15n) / 10n
        gas.push(padded > 300_000n ? padded : 300_000n)
        break
      } catch (e) {
        if (i >= 5) throw e
        await sleep(3000)
      }
    }
  }
  const hashes = await withLock('relayer', async () => {
    const base = await pub.getTransactionCount({ address: account.address, blockTag: 'pending' })
    return Promise.all(calls.map((call, i) => wallet.writeContract({ ...call, account, chain, gas: gas[i], nonce: base + i } as never)))
  })
  const receipts = await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash, timeout: 120_000 })))
  receipts.forEach((r, i) => {
    if (r.status !== 'success') throw new Error(`${calls[i].functionName} reverted: ${r.transactionHash}`)
  })
  return receipts
}

export type Records = { addr?: Address; text?: Record<string, string>; data?: Record<string, Hex> }
export const recordsCall = (name: string, records: { addr?: Address; text?: Record<string, string>; data?: Record<string, Hex> }): Call => {
  const dns = dnsEncode(name)
  const calls: Hex[] = []
  for (const [k, v] of Object.entries(records.data ?? {})) calls.push(encodeFunctionData({ abi: resolverRolesAbi, functionName: 'setData', args: [dns, k, v] }))
  if (records.addr) calls.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setAddress', args: [dns, COIN_ETH, records.addr] }))
  for (const [k, v] of Object.entries(records.text ?? {})) calls.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns, k, v] }))
  return { address: resolver(), abi: resolverAbi as Abi, functionName: 'multicall', args: [calls] }
}
const registerCall = (registry: Address, label: string, subregistry: Address = zeroAddress): Call => ({
  address: registry,
  abi: registryAbi as Abi,
  functionName: 'register',
  args: [label, c().account.address, subregistry, resolver(), ALL_ROLES, BigInt(Math.floor(Date.now() / 1000) + 365 * 86400)],
})
const deployRegistryCall = (): Call => ({
  address: ENS.factory,
  abi: factoryAbi as Abi,
  functionName: 'deployProxy',
  args: [ENS.registryImpl, BigInt(keccak256(stringToHex(`${c().account.address}${Date.now()}${Math.random()}`))), encodeFunctionData({ abi: initRegistryAbi, functionName: 'initialize', args: [[[c().account.address, ALL_ROLES]]] })],
})

export async function labelFree(label: string) {
  const r = (await c().pub.readContract({ address: parentRegistry(), abi: registryAbi, functionName: 'getResolver', args: [label] })) as Address
  return r === zeroAddress
}

export type AgentWallet = { key: Hex; pqSeed: string; address: Address; hederaId?: string }

export function newAgentWallet(): AgentWallet {
  const key = generatePrivateKey()
  return { key, pqSeed: randomBytes(32).toString('hex'), address: privateKeyToAccount(key).address }
}

const agentRecords = (a: AgentWallet, context: string) => ({
  addr: a.address,
  text: { [KEYS.context]: context, [KEYS.web]: process.env.MERCHANT_URL ?? '', [KEYS.pq]: pqCommit(pqKeys(a.pqSeed).publicKey) },
  // ENSIP-31: paid in HBAR on Hedera testnet
  data: { 'payment-preference': encodePaymentPreference([{ chainId: HEDERA_TESTNET, token: null }]) },
})

// owner name <label>.agentag.eth vouching for ownerId, with its own registry, and the first agent under it
// v2 passes its own agent records (vault and ML-DSA-87 key) instead of a v1 wallet
type AgentSpec = { agent: AgentWallet; records?: undefined } | { agent?: undefined; records: Records }
const recordsFor = (input: AgentSpec & { context: string }) => input.records ?? agentRecords(input.agent!, input.context)

export async function provisionOwner(input: { label: string; ownerId: Hex; agentLabel: string; context: string; extra?: Call[] } & AgentSpec) {
  const ownerName = `${input.label}.${PARENT}`
  const agentName = `${input.agentLabel}.${ownerName}`
  const [deployed] = await sendRound([deployRegistryCall(), recordsCall(ownerName, { text: { [KEYS.owner]: input.ownerId } }), recordsCall(agentName, recordsFor(input)), ...(input.extra ?? [])])
  const [log] = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: deployed.logs })
  const registry = log.args.proxyAddress as Address
  await sendRound([registerCall(parentRegistry(), input.label, registry), registerCall(registry, input.agentLabel)])
  return { ownerName, agentName, registry }
}

// another agent under an owner name that already exists
export async function provisionAgent(input: { ownerName: string; registry: Address; agentLabel: string; context: string; extra?: Call[] } & AgentSpec) {
  const agentName = `${input.agentLabel}.${input.ownerName}`
  await sendRound([recordsCall(agentName, recordsFor(input)), registerCall(input.registry, input.agentLabel), ...(input.extra ?? [])])
  return agentName
}

export type Auth = { r: Hex; s: Hex; challengeIndex: bigint; typeIndex: bigint; authenticatorData: Hex; clientDataJSON: string }

export const mandateDigest = (ownerId: Hex, agent: Address, cap: bigint, expiry: bigint, scope: string) =>
  c().pub.readContract({ address: mandateAddress(), abi: mandateAbi, functionName: 'issueDigest', args: [ownerId, agent, cap, expiry, scope] })
export const revokeDigest = (ownerId: Hex, agent: Address) => c().pub.readContract({ address: mandateAddress(), abi: mandateAbi, functionName: 'revokeDigest', args: [ownerId, agent] })
export const ownerIdOf = (qx: Hex, qy: Hex) => c().pub.readContract({ address: mandateAddress(), abi: mandateAbi, functionName: 'ownerId', args: [qx, qy] })

export const issueCall = (qx: Hex, qy: Hex, agent: Address, cap: bigint, expiry: bigint, scope: string, auth: Auth): Call => ({
  address: mandateAddress(),
  abi: mandateAbi as Abi,
  functionName: 'issue',
  args: [qx, qy, agent, cap, expiry, scope, auth],
})

export async function issueMandate(qx: Hex, qy: Hex, agent: Address, cap: bigint, expiry: bigint, scope: string, auth: Auth) {
  const [r] = await sendRound([{ address: mandateAddress(), abi: mandateAbi as Abi, functionName: 'issue', args: [qx, qy, agent, cap, expiry, scope, auth] }])
  return r.transactionHash
}
export async function revokeMandate(qx: Hex, qy: Hex, agent: Address, auth: Auth) {
  const [r] = await sendRound([{ address: mandateAddress(), abi: mandateAbi as Abi, functionName: 'revoke', args: [qx, qy, agent, auth] }])
  return r.transactionHash
}

// ---- Hedera ----

const hedera = (id: string, key: string) => Client.forTestnet().setOperator(id, PrivateKey.fromStringECDSA(key))

// a Hedera account whose ECDSA key is the agent's, so the x402 payer matches its ENS address
export async function fundHedera(a: AgentWallet, hbar = 0.2) {
  const client = hedera(env('HEDERA_OPERATOR_ID'), env('HEDERA_OPERATOR_KEY'))
  try {
    const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(PrivateKey.fromStringECDSA(a.key.slice(2))).setInitialBalance(new Hbar(hbar)).execute(client)
    a.hederaId = (await tx.getReceipt(client)).accountId!.toString()
    return a.hederaId
  } finally {
    client.close()
  }
}

// a report from one of the trusted merchants
export async function report(from: 'merchant' | 'second', body: object) {
  const [id, key] = from === 'merchant' ? [env('HEDERA_OPERATOR_ID'), env('HEDERA_OPERATOR_KEY')] : [env('MERCHANT2_HEDERA_ID'), env('MERCHANT2_KEY')]
  const client = hedera(id, key)
  try {
    const tx = await new TopicMessageSubmitTransaction({ topicId: env('HCS_TOPIC_ID'), message: JSON.stringify(body) }).execute(client)
    await tx.getReceipt(client)
    return tx.transactionId.toString()
  } finally {
    client.close()
  }
}

// ---- key vault: agent keys made on request are stored encrypted, testnet only ----

const vaultKey = () => createHash('sha256').update(env('AGENT_VAULT_KEY')).digest()
export function seal(v: object): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', vaultKey(), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(v), 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.')
}
export function unseal<T>(v: string): T {
  const [iv, tag, data] = v.split('.').map((s) => Buffer.from(s, 'base64'))
  const d = createDecipheriv('aes-256-gcm', vaultKey(), iv)
  d.setAuthTag(tag)
  return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString('utf8'))
}
