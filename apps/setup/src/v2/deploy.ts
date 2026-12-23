// pnpm v2:deploy [--chain 43113]: brings v2 up on Base Sepolia, or the chain named, and the demo agent's names on Sepolia. Every step
// is skipped when already done, like onchain.ts, so reruns are safe.
//   --no-ens stops before the ENS names, for a rehearsal on a local fork
//   --warm   after tier1Age: three paid tabs on two merchants, so the demo owner reaches tier 1
//   --smoke  deposits 0.000001 USDC for a throwaway agent and checks the vault counts it
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createPublicClient, createWalletClient, erc20Abi, formatEther, http, keccak256, namehash, toHex, type Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { sepolia } from 'viem/chains'
import { KEYS, v2 } from '@agentag/core'
import { makeSubname, setRecords } from '../ens.ts'
import { readEnv, setEnv } from '../env.ts'
import { MAX_TAB_TTL, MERCHANT_HOSTS, V2_CONFIG as cfg } from './config.ts'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const artifact = (path: string) => JSON.parse(readFileSync(`${ROOT}contracts/out/${path}.json`, 'utf8')) as { abi: Abi; bytecode: { object: Hex } }
const ART = {
  factory: artifact('MLDSAKeyFactory.sol/MLDSAKeyFactory'),
  verifier: artifact('v2/MLDSAVerifier.sol/MLDSAVerifier'),
  registry: artifact('OwnerRegistry.sol/OwnerRegistry'),
  vault: artifact('MandateVault.sol/MandateVault'),
}

let env = readEnv()
const save = (v: Record<string, string>) => (setEnv(v), (env = readEnv()))
const log = (s: string) => console.log(`  ${s}`)
const step = (s: string) => console.log(`\n${s}`)
const flags = new Set(process.argv.slice(2))

const at = process.argv.indexOf('--chain')
const chainId = at > 0 ? Number(process.argv[at + 1]) : v2.DEFAULT_CHAIN
const net = v2.networkOf(chainId)
const k = (name: string) => v2.envKey(chainId, name)
const coin = (amount: bigint) => `${v2.usdc(amount)} USDC`
// the first chain's agent kept its own variable name
const AGENT_NAME = chainId === v2.DEFAULT_CHAIN ? 'AGENT_V2_ENS_NAME' : k('AGENT_ENS_NAME')
const AGENT_LABEL: Record<number, string> = { 84532: 'pq', 43113: 'avax' }

const chain = v2.createPqChain({ privateKey: env.RELAYER_PRIVATE_KEY as Hex, chainId, rpcUrl: v2.rpcOf(chainId, env) })
const { pub, wallet, account } = chain

async function deploy(name: keyof typeof ART, args: readonly unknown[] = []) {
  const hash = await wallet.deployContract({ abi: ART[name].abi, bytecode: ART[name].bytecode.object, args, account, chain: wallet.chain } as never)
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 })
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`deploy ${name} failed: ${hash}`)
  log(`${name} ${r.contractAddress}`)
  return r.contractAddress
}

step('Balances')
const [gas, funds] = await Promise.all([
  pub.getBalance({ address: account.address }),
  pub.readContract({ address: net.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [account.address] }),
])
log(`${net.name} ${account.address}: ${formatEther(gas)} ${net.gas} for gas, ${coin(funds)}`)
// three bonds and a deposit; a run of the lab needs a little more
const needs = cfg.registry.minBond + 2n * cfg.registry.merchantBond + cfg.demo.deposit
if (!env[k('VAULT')] && (gas === 0n || funds < needs)) throw new Error(`the relayer needs ${net.gas} for gas and at least ${coin(needs)} on ${net.name} (faucet.circle.com)`)

step('Seeds')
const seed = () => randomBytes(32).toString('hex')
for (const k of ['GOVERNOR_PQ_SEED', 'MERCHANT1_PQ_SEED', 'MERCHANT2_PQ_SEED', 'DEMO_OWNER_PQ_SEED', 'AGENT_V2_PQ_SEED', 'ATTESTER_PQ_SEED']) if (!env[k]) save({ [k]: seed() })
if (!env.CRON_SECRET) save({ CRON_SECRET: randomBytes(24).toString('base64url') })
if (!env[AGENT_NAME]) save({ [AGENT_NAME]: `${AGENT_LABEL[chainId]}.${env.ENS_PARENT_LABEL || 'agentag'}.eth` })
const governor = v2.pqKeys(env.GOVERNOR_PQ_SEED)
const merchants = [v2.pqKeys(env.MERCHANT1_PQ_SEED), v2.pqKeys(env.MERCHANT2_PQ_SEED)]
const owner = v2.pqKeys(env.DEMO_OWNER_PQ_SEED)
const agent = v2.pqKeys(env.AGENT_V2_PQ_SEED)
const session = v2.sessionKeyOf(env.AGENT_V2_PQ_SEED)
save({ MERCHANT1_ID: merchants[0].keyId, MERCHANT2_ID: merchants[1].keyId, DEMO_OWNER_ID: owner.keyId, AGENT_V2_ID: agent.keyId })
log('governor, two merchants, the demo owner and the demo agent each have an ML-DSA-87 key')

step('Contracts')
if (!env[k('FACTORY')]) save({ [k('FACTORY')]: await deploy('factory') })
if (!env[k('VERIFIER')]) save({ [k('VERIFIER')]: await deploy('verifier', [env[k('FACTORY')]]) })
const pre: v2.Deployment = { chainId, verifier: env[k('VERIFIER')] as Address, registry: '0x0000000000000000000000000000000000000000', vault: '0x0000000000000000000000000000000000000000' }
await chain.registerKeys(pre, [governor.publicKey])
if (!env[k('REGISTRY')]) {
  save({ [k('REGISTRY')]: await deploy('registry', [env[k('VERIFIER')], governor.keyId, cfg.registry, net.usdc]) })
}
if (!env[k('VAULT')]) save({ [k('VAULT')]: await deploy('vault', [env[k('VERIFIER')], env[k('REGISTRY')], MAX_TAB_TTL]) })
const d = v2.deploymentFromEnv(env, chainId)!
const vaultOf = (await pub.readContract({ address: d.registry, abi: v2.ownerRegistryAbi, functionName: 'vault' }).catch(() => null)) as Address | null
if (!vaultOf || vaultOf === '0x0000000000000000000000000000000000000000') {
  await chain.send([{ address: d.registry, abi: v2.ownerRegistryAbi as Abi, functionName: 'setVault', args: [d.vault] }])
  log('registry knows its vault')
}
for (const spender of [d.registry, d.vault]) {
  const allowed = await pub.readContract({ address: net.usdc, abi: erc20Abi, functionName: 'allowance', args: [account.address, spender] })
  if (allowed < 10n ** 12n) await chain.send([v2.calls.approve(net.usdc, spender, 2n ** 256n - 1n)])
}
log(`verifier ${d.verifier}\n  registry ${d.registry}\n  vault    ${d.vault}`)

step('Keys registered on the verifier (three parts each)')
await chain.registerKeys(d, [...merchants.map((m) => m.publicKey), owner.publicKey, agent.publicKey])
log('merchants, demo owner and demo agent')

step('Merchants: bonded and approved by the governor')
for (const [i, m] of merchants.entries()) {
  const rec = await pub.readContract({ address: d.registry, abi: v2.ownerRegistryAbi, functionName: 'merchants', args: [m.keyId] })
  if (!rec.enrolled) {
    const hostHash = keccak256(toHex(MERCHANT_HOSTS[i]))
    const sig = v2.signDigest(m.secretKey, v2.digests.merchantEnroll(d, m.keyId, account.address, hostHash))
    await chain.send([{ address: d.registry, abi: v2.ownerRegistryAbi as Abi, functionName: 'enrollMerchant', args: [m.keyId, account.address, hostHash, cfg.registry.merchantBond, sig] }])
  }
  if (!(await pub.readContract({ address: d.registry, abi: v2.ownerRegistryAbi, functionName: 'isActiveMerchant', args: [m.keyId] }))) {
    const nonce = await v2.nonceOf(pub, d, 'registry', governor.keyId)
    const sig = v2.signDigest(governor.secretKey, v2.digests.approveMerchant(d, governor.keyId, nonce, m.keyId, true))
    await chain.send([{ address: d.registry, abi: v2.ownerRegistryAbi as Abi, functionName: 'approveMerchant', args: [m.keyId, true, sig] }])
  }
  log(`merchant ${i + 1} (${MERCHANT_HOSTS[i]}) active`)
}

step('Demo owner bonded, demo agent funded and given a mandate')
const name = env[AGENT_NAME]
const ownerView = await v2.readOwner(pub, d.registry, owner.keyId)
if (ownerView.status === 'None') await chain.send([v2.calls.enroll(d, owner.keyId, v2.signDigest(owner.secretKey, v2.digests.enroll(d, owner.keyId)), cfg.registry.minBond)])
log(`owner ${owner.keyId.slice(0, 10)}… ${(await v2.readOwner(pub, d.registry, owner.keyId)).status}`)
let mandate = await v2.readMandate(pub, d.vault, agent.keyId)
if (!mandate || mandate.revoked || mandate.sessionKey.toLowerCase() !== session.address.toLowerCase() || mandate.expiry < Date.now() / 1000 + 86400) {
  const m = { agentId: agent.keyId, nameNode: namehash(name), cap: cfg.demo.cap, expiry: BigInt(Math.floor(Date.now() / 1000) + 60 * 86400), merchantIds: merchants.map((x) => x.keyId), sessionKey: session.address }
  const nonce = await v2.nonceOf(pub, d, 'vault', owner.keyId)
  const bound = await pub.readContract({ address: d.vault, abi: v2.mandateVaultAbi, functionName: 'boundOwnerOf', args: [agent.keyId] })
  const bindSig = bound === `0x${'0'.repeat(64)}` ? v2.signDigest(agent.secretKey, v2.digests.bindAgent(d, agent.keyId, owner.keyId)) : '0x'
  await chain.send([v2.calls.issue(d, owner.keyId, m, v2.signDigest(owner.secretKey, v2.digests.issue(d, owner.keyId, nonce, m)), bindSig)])
  mandate = await v2.readMandate(pub, d.vault, agent.keyId)
}
if (mandate!.balance < cfg.demo.deposit / 3n) await chain.send([v2.calls.deposit(d, agent.keyId, cfg.demo.deposit)])
mandate = await v2.readMandate(pub, d.vault, agent.keyId)
log(`mandate: cap ${coin(mandate!.cap)}, ${coin(mandate!.balance)} in the vault, both merchants allowed`)

if (flags.has('--no-ens')) {
  console.log('\nStopping before ENS (--no-ens): the contracts, merchants and demo agent are up.')
  process.exit(0)
}

step(`ENS: ${name} points at the vault and the agent's ML-DSA-87 key (Sepolia)`)
const sepTransport = http(env.SEPOLIA_RPC_URL || undefined, { timeout: 60_000, retryCount: 3 })
const sepAccount = privateKeyToAccount(env.RELAYER_PRIVATE_KEY as Hex)
const ens = { pub: createPublicClient({ chain: sepolia, transport: sepTransport }), wallet: createWalletClient({ chain: sepolia, transport: sepTransport, account: sepAccount }) } as never
await makeSubname(ens, env.ENS_SUBREGISTRY as Address, name.split('.')[0], env.ENS_RESOLVER as Address)
const want = {
  [KEYS.pq]: v2.pqKeyRecord(agent.keyId),
  [v2.V2_KEYS.vault]: v2.vaultRecord(d.chainId, d.vault),
  [v2.V2_KEYS.ownerV2]: owner.keyId,
  [KEYS.context]: 'agentag v2 demo agent: pays merchants in USDC from a vault that enforces its mandate',
  [KEYS.web]: env.MERCHANT_URL ?? '',
}
const sepPub = createPublicClient({ chain: sepolia, transport: sepTransport })
const current = await Promise.all(Object.keys(want).map((k) => sepPub.getEnsText({ name, key: k, universalResolverAddress: '0x5d25c1d6acbb71b7a28aa7899618a3412a8303e3' }).catch(() => null)))
const stale = Object.fromEntries(Object.entries(want).filter(([, v], i) => current[i] !== v))
if (Object.keys(stale).length) await setRecords(ens, env.ENS_RESOLVER as Address, name, { text: stale })
log(Object.keys(stale).length ? `wrote ${Object.keys(stale).join(', ')}` : 'records already set')

if (flags.has('--smoke')) {
  step('Smoke: the vault counts the smallest unit of USDC')
  const throwaway = keccak256(toHex(`smoke${Date.now()}`))
  await chain.send([v2.calls.deposit(d, throwaway, 1n)])
  const bal = await pub.readContract({ address: d.vault, abi: v2.mandateVaultAbi, functionName: 'balanceOf', args: [throwaway] })
  if (bal !== 1n) throw new Error(`expected 1 unit, vault says ${bal}`)
  log('1 unit in, 1 unit counted')
}

if (flags.has('--warm')) {
  step('Warm: three paid tabs on two merchants for the demo owner')
  const o = await v2.readOwner(pub, d.registry, owner.keyId)
  if (Date.now() / 1000 - o.joinedAt < Number(cfg.registry.tier1Age)) {
    log(`too early: tier 1 needs ${cfg.registry.tier1Age}s of history, ${Math.round(Number(cfg.registry.tier1Age) - (Date.now() / 1000 - o.joinedAt))}s to go`)
  } else {
    for (const m of [merchants[0], merchants[0], merchants[1]]) {
      const extra: v2.TabExtra = { vault: d.vault, chainId: d.chainId, merchantId: m.keyId, registry: d.registry, tabAmount: cfg.price.toString(), tabTtl: 600 }
      const tabNonce = BigInt(`0x${randomBytes(16).toString('hex')}`)
      const expiry = Math.floor(Date.now() / 1000) + 600
      const amount = cfg.price
      await chain.send([v2.calls.openTab(d, agent.keyId, tabNonce, m.keyId, amount, expiry, await session.sign(v2.openDigest(extra, agent.keyId, tabNonce, amount, expiry)))])
      const tabId = v2.tabIdOf(agent.keyId, tabNonce)
      await chain.send([v2.calls.closeTab(d, tabId, amount, await session.sign(v2.voucherDigest(extra, agent.keyId, tabId, amount)))])
    }
  }
  const after = await v2.readOwner(pub, d.registry, owner.keyId)
  log(`tier ${after.tier}, ${after.paidTabs} paid tabs with ${after.distinctMerchants} merchants, ${coin(after.dailyLimit)} a day`)
}

step('verifyAgentV2')
const v = await v2.verifyAgentV2({ name, registry: d.registry, vault: d.vault, verifier: d.verifier, pqChainId: chainId, merchantId: merchants[0].keyId, amount: cfg.tabAmount, sepoliaRpcUrl: env.SEPOLIA_RPC_URL, pq: pub })
for (const c of v.checks) log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.id.padEnd(8)} ${c.label}${c.detail ? ` (${c.detail})` : ''}`)
console.log(v.allowed ? `\n${name} is allowed to pay merchant 1.` : `\n${name} is NOT allowed yet.`)
