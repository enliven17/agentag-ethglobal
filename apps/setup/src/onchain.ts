import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AccountCreateTransaction, Client, Hbar, PrivateKey, TopicCreateTransaction } from '@hiero-ledger/sdk'
import { createPublicClient, createWalletClient, encodeFunctionData, formatEther, http, keccak256, namehash, parseEther, parseEventLogs, toHex, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { chain, consentDomain, consentTypes, DELEGABLE_KEYS, dnsName, encodePaymentPreference, HEDERA_TESTNET, IDENTITY_REGISTRY, identityAbi, KEYS, mandateAbi, MIRROR_NODE, ownedAccountRecords, pqCommit, pqKeys, registrationFile, registrationKey, resolverRolesAbi, ROLE_SET_TEXT, keyResource, toJSON, verifyAgent, trustedReporters } from '@agentag/core'
import { readEnv, setEnv } from './env.ts'
import { deployRegistry, deployResolver, makeSubname, registerEth, registryAbi, setRecords } from './ens.ts'
import { decodeSoftKey, encodeSoftKey, newSoftKey, signDigest } from './passkey.ts'

// Brings up everything on chain for the demo. Every step checks .env first, so a rerun picks up where it stopped.
const log = (s: string) => console.log(`  ${s}`)
const step = (s: string) => console.log(`\n${s}`)
let env = readEnv()
const save = (v: Record<string, string>) => {
  setEnv(v)
  env = readEnv()
}

if (!env.RELAYER_PRIVATE_KEY) throw new Error('No wallet yet. Run pnpm keys first.')
const account = privateKeyToAccount(env.RELAYER_PRIVATE_KEY as Hex)
const transport = http(env.SEPOLIA_RPC_URL || undefined)
const pub = createPublicClient({ chain, transport })
const wallet = createWalletClient({ chain, transport, account })
const c = { pub, wallet } as never

step('Balances')
const eth = await pub.getBalance({ address: account.address })
log(`Sepolia ${formatEther(eth)} ETH at ${account.address}`)
if (eth < 20_000_000_000_000_000n) throw new Error('Need at least 0.02 Sepolia ETH on the address above.')
const mirror = await fetch(`${MIRROR_NODE}/api/v1/accounts/${account.address}`).then((r) => (r.ok ? r.json() : null))
if (!mirror?.account) throw new Error('No Hedera account on this address yet. Send it testnet HBAR from portal.hedera.com/faucet, wait a minute, rerun.')
log(`Hedera ${mirror.account} with ${mirror.balance.balance / 1e8} HBAR`)
if (env.HEDERA_OPERATOR_ID !== mirror.account) save({ HEDERA_OPERATOR_ID: mirror.account, MERCHANT_HEDERA_ID: mirror.account })
const hedera = Client.forTestnet().setOperator(env.HEDERA_OPERATOR_ID, PrivateKey.fromStringECDSA(env.HEDERA_OPERATOR_KEY))

step('HCS topic for receipts and reports')
if (!env.HCS_TOPIC_ID) {
  const receipt = await (await new TopicCreateTransaction().setTopicMemo('agentag owner records').execute(hedera)).getReceipt(hedera)
  save({ HCS_TOPIC_ID: receipt.topicId!.toString() })
}
log(env.HCS_TOPIC_ID)

step('Second merchant (a distinct trusted reporter, so two merchants can ban an owner)')
if (!env.MERCHANT2_KEY) {
  const key = PrivateKey.generateECDSA()
  const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(key).setInitialBalance(new Hbar(5)).execute(hedera)
  const { accountId } = await tx.getReceipt(hedera)
  save({ MERCHANT2_KEY: key.toStringRaw(), MERCHANT2_HEDERA_ID: accountId!.toString() })
}
if (!env.TRUSTED_REPORTERS) save({ TRUSTED_REPORTERS: [env.MERCHANT_HEDERA_ID, env.MERCHANT2_HEDERA_ID].join(',') })
log(`trusted reporters ${env.TRUSTED_REPORTERS}`)

step('Agent wallet')
if (!env.AGENT_PRIVATE_KEY) {
  const hex = generatePrivateKey()
  const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(PrivateKey.fromStringECDSA(hex.slice(2))).setInitialBalance(new Hbar(10)).execute(hedera)
  const { accountId } = await tx.getReceipt(hedera)
  save({ AGENT_PRIVATE_KEY: hex, AGENT_HEDERA_ID: accountId!.toString() })
}
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY as Hex).address
if (!env.AGENT_PQ_SEED) save({ AGENT_PQ_SEED: randomBytes(32).toString('hex') })
log(`${agent} / Hedera ${env.AGENT_HEDERA_ID}`)

step('AgentMandate contract')
if (!env.MANDATE_ADDRESS) {
  const contracts = fileURLToPath(new URL('../../../contracts', import.meta.url))
  spawnSync('forge', ['build'], { cwd: contracts, stdio: 'inherit', shell: true })
  const artifact = JSON.parse(readFileSync(`${contracts}/out/AgentMandate.sol/AgentMandate.json`, 'utf8'))
  const hash = await wallet.deployContract({ abi: mandateAbi, bytecode: artifact.bytecode.object })
  const { contractAddress } = await pub.waitForTransactionReceipt({ hash })
  save({ MANDATE_ADDRESS: contractAddress!, NEXT_PUBLIC_MANDATE_ADDRESS: contractAddress! })
}
const MANDATE = env.MANDATE_ADDRESS as Hex
log(MANDATE)

step('Demo owner passkey')
if (!env.DEMO_OWNER_KEY) save({ DEMO_OWNER_KEY: encodeSoftKey(newSoftKey()) })
const owner = decodeSoftKey(env.DEMO_OWNER_KEY)
const ownerId = await pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'ownerId', args: [owner.qx, owner.qy] })
log(`owner id ${ownerId}`)

step('ENS names')
if (!env.ENS_PARENT_LABEL) save({ ENS_PARENT_LABEL: `agentowner-${randomBytes(3).toString('hex')}` })
const parent = `${env.ENS_PARENT_LABEL}.eth`
const agentName = `shop.${parent}`
if (!env.ENS_RESOLVER) save({ ENS_RESOLVER: await deployResolver(c) })
if (!env.ENS_SUBREGISTRY) save({ ENS_SUBREGISTRY: await deployRegistry(c) })
const resolver = env.ENS_RESOLVER as Hex
log(`resolver ${resolver}, registry ${env.ENS_SUBREGISTRY}`)
await registerEth(c, env.ENS_PARENT_LABEL, env.ENS_SUBREGISTRY as Hex, resolver, log)
await setRecords(c, resolver, parent, { text: { [KEYS.owner]: ownerId } })
log(`${parent} vouches for the owner id`)
await makeSubname(c, env.ENS_SUBREGISTRY as Hex, 'shop', resolver)
await setRecords(c, resolver, agentName, { addr: agent, text: { [KEYS.context]: 'Buys market data for its owner', [KEYS.web]: env.MERCHANT_URL || 'http://localhost:4021', [KEYS.pq]: pqCommit(pqKeys(env.AGENT_PQ_SEED).publicKey) } })
save({ AGENT_ENS_NAME: agentName })
log(`${agentName} points at the agent wallet`)

step('ERC-8004 identity, linked both ways with ENSIP-25')
const description = 'Buys market data for its owner'
if (!env.AGENT_8004_ID) {
  const hash = await wallet.writeContract({ address: IDENTITY_REGISTRY, abi: identityAbi, functionName: 'register', args: [registrationFile({ name: agentName, description, endpoint: env.MERCHANT_URL })] })
  const receipt = await pub.waitForTransactionReceipt({ hash })
  const [minted] = parseEventLogs({ abi: identityAbi, eventName: 'Transfer', logs: receipt.logs })
  save({ AGENT_8004_ID: minted.args.tokenId.toString() })
}
const agentId = BigInt(env.AGENT_8004_ID)
// the registration file lists its own id, so it is written again once the id is known
const uri = registrationFile({ name: agentName, description, endpoint: env.MERCHANT_URL, agentId })
const currentUri = await pub.readContract({ address: IDENTITY_REGISTRY, abi: identityAbi, functionName: 'tokenURI', args: [agentId] })
if (currentUri !== uri) await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: IDENTITY_REGISTRY, abi: identityAbi, functionName: 'setAgentURI', args: [agentId, uri] }) })
await setRecords(c, resolver, agentName, { text: { [KEYS.erc8004]: agentId.toString(), [registrationKey(chain.id, IDENTITY_REGISTRY, agentId.toString())]: '1' } })
log(`ERC-8004 #${agentId} names ${agentName}, and ${agentName} points back at it`)

step('Its own resolver, so the owner can hand the agent some of its records (ENSv2 resolver roles)')
// a role on a resolver covers every name it serves, so the agent gets a resolver of its own
if (!env.AGENT_RESOLVER) save({ AGENT_RESOLVER: await deployResolver(c) })
const agentResolver = env.AGENT_RESOLVER as Hex
const agentAccount = privateKeyToAccount(env.AGENT_PRIVATE_KEY as Hex)
const send = async (address: Hex, functionName: 'setData' | 'grantSetterRoles', args: readonly unknown[]) => {
  const { request } = await pub.simulateContract({ account, address, abi: resolverRolesAbi, functionName, args } as never)
  const receipt = await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(request as never) })
  if (receipt.status !== 'success') throw new Error(`${functionName} reverted: ${receipt.transactionHash}`)
}
// copy what the shared resolver holds for the agent, then add the new records
await setRecords(c, agentResolver, agentName, {
  addr: agent,
  text: {
    [KEYS.context]: description,
    [KEYS.web]: env.MERCHANT_URL || 'http://localhost:4021',
    [KEYS.pq]: pqCommit(pqKeys(env.AGENT_PQ_SEED).publicKey),
    [KEYS.erc8004]: agentId.toString(),
    [registrationKey(chain.id, IDENTITY_REGISTRY, agentId.toString())]: '1',
  },
})
log('records copied to the agent resolver')

// ENSIP-31: the agent is paid in HBAR on Hedera testnet
await send(agentResolver, 'setData', [dnsName(agentName), 'payment-preference', encodePaymentPreference([{ chainId: HEDERA_TESTNET, token: null }])])
log('payment-preference: HBAR on Hedera testnet')

// ENSIP-28: the agent's Hedera account (same key, EVM alias) consents to being listed, signed by that key
const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 365 * 86400)
const signature = await agentAccount.signTypedData({ domain: consentDomain(), types: consentTypes, primaryType: 'Consent', message: { node: namehash(agentName), accountChainId: BigInt(HEDERA_TESTNET), account: agent, expiresAt } })
for (const [key, value] of Object.entries(ownedAccountRecords([{ chainId: HEDERA_TESTNET, account: agent, expiresAt, signature }]))) await send(agentResolver, 'setData', [dnsName(agentName), key, value])
log(`accounts[${HEDERA_TESTNET}] lists ${agent} with its signed consent`)

// the agent may write agent-status and agent-context on this resolver, and nothing else
for (const key of DELEGABLE_KEYS) {
  const has = await pub.readContract({ address: agentResolver, abi: resolverRolesAbi, functionName: 'hasRoles', args: [keyResource(key), ROLE_SET_TEXT, agent] })
  if (!has) await send(agentResolver, 'grantSetterRoles', [encodeFunctionData({ abi: resolverRolesAbi, functionName: 'setText', args: ['0x', key, ''] }), agent])
}
log(`${agent} may edit ${DELEGABLE_KEYS.join(', ')}`)

// point the name at its own resolver
const shopLabel = agentName.split('.')[0]
const current = await pub.readContract({ address: env.ENS_SUBREGISTRY as Hex, abi: registryAbi, functionName: 'getResolver', args: [shopLabel] })
if (current.toLowerCase() !== agentResolver.toLowerCase()) {
  const { request } = await pub.simulateContract({ account, address: env.ENS_SUBREGISTRY as Hex, abi: [{ type: 'function', name: 'setResolver', stateMutability: 'nonpayable', inputs: [{ name: 'anyId', type: 'uint256' }, { name: 'resolver', type: 'address' }], outputs: [] }] as const, functionName: 'setResolver', args: [BigInt(keccak256(toHex(shopLabel))), agentResolver] })
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(request) })
}
log(`${agentName} now resolves through ${agentResolver}`)

// the agent pays its own gas when it writes its records
if ((await pub.getBalance({ address: agent })) < parseEther('0.002')) {
  await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ to: agent, value: parseEther('0.005') }) })
  log('sent the agent 0.005 Sepolia ETH for its own record updates')
}

step('Mandate signed by the owner passkey')
const existing = await pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'mandateOf', args: [agent] })
// the hosts the agent may pay: MANDATE_SCOPE, or the merchant's host plus localhost for local runs
const merchantHost = new URL(env.MERCHANT_URL || 'http://localhost:4021').hostname
const scope = env.MANDATE_SCOPE || [...new Set([merchantHost, 'localhost'])].join(',')
// long enough to outlast judging; reissued once less than half of it is left
const days = Number(env.MANDATE_DAYS || 60)
if (existing.owner === ownerId && !existing.revoked && existing.scope === scope && Number(existing.expiry) > Date.now() / 1000 + (days / 2) * 86400) log(`already active for ${scope} until ${new Date(Number(existing.expiry) * 1000).toISOString().slice(0, 10)}`)
else {
  const cap = 50n * 100_000_000n // 50 HBAR in tinybars
  const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86400)
  const digest = await pub.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'issueDigest', args: [ownerId, agent, cap, expiry, scope] })
  const { request } = await pub.simulateContract({ account, address: MANDATE, abi: mandateAbi, functionName: 'issue', args: [owner.qx, owner.qy, agent, cap, expiry, scope, signDigest(owner, digest)] })
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(request) })
  log(`50 HBAR, ${scope}, ${days} days`)
}

step('Verify')
const verdict = await verifyAgent({ name: agentName, mandateAddress: MANDATE, topicId: env.HCS_TOPIC_ID, client: pub as never, trusted: trustedReporters(env.TRUSTED_REPORTERS) })
for (const ch of verdict.checks) log(`${ch.ok ? 'ok  ' : 'FAIL'} ${ch.label}`)
console.log(`\n${verdict.allowed ? 'All set.' : 'Some checks fail, see above.'} Try: pnpm merchant, then pnpm agent ${agentName}\n`)
if (!verdict.allowed) console.log(toJSON(verdict))
hedera.close()
