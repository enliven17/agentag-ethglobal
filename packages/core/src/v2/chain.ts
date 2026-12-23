// Sending v2 transactions. One relayer pays the gas for everyone (it has no authority: every action
// is authorised by an ML-DSA-87 signature inside the call). Independent calls go out together with
// consecutive nonces, so registering a key's three parts takes one block, not three.
import { createPublicClient, createWalletClient, erc20Abi, http, type Abi, type Address, type Chain, type Hex, type PublicClient, type TransactionReceipt, type Transport, type WalletClient } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { mandateVaultAbi, ownerRegistryAbi, pqVerifierAbi } from './abi.ts'
import { actionDigest, fieldsFor } from './digests.ts'
import { DEFAULT_CHAIN, networkOf, readTransport, type Deployment, type Network } from './networks.ts'
import { keyIdOf } from './pq.ts'

export type PqCall = { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; value?: bigint; gas?: bigint }
export type Signer = (digest: Hex) => Hex | Promise<Hex>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type NonceStore = { get(): Promise<number>; set(n: number): Promise<void> }

export type PqChain = {
  network: Network
  account: PrivateKeyAccount
  pub: PublicClient
  wallet: WalletClient<Transport, Chain, PrivateKeyAccount>
  // every call must be independent of the others: they land in the same block
  send(calls: PqCall[]): Promise<TransactionReceipt[]>
  // why a call would revert, by the contract's own error name; null when it would succeed
  refusal(call: PqCall): Promise<string | null>
  registerKeys(d: Deployment, keys: Uint8Array[]): Promise<TransactionReceipt[]>
}

export function createPqChain(opts: { privateKey: Hex; chainId?: number; rpcUrl?: string; lock?: <T>(fn: () => Promise<T>) => Promise<T>; nonces?: NonceStore }): PqChain {
  const account = privateKeyToAccount(opts.privateKey)
  const network = networkOf(opts.chainId ?? DEFAULT_CHAIN)
  // sends go to one node only: a second node could accept a transaction the first already has
  const transport = http(opts.rpcUrl || network.rpc, { timeout: 60_000, retryCount: 3 })
  const pub = createPublicClient({ chain: network.chain, transport: readTransport(network.chain.id, opts.rpcUrl) }) as PublicClient
  const wallet = createWalletClient({ chain: network.chain, transport, account })
  // without a shared lock (one process), a promise chain keeps nonces in order
  let queue: Promise<unknown> = Promise.resolve()
  const lock = opts.lock ?? (<T>(fn: () => Promise<T>) => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => null)
    return run
  })

  let next = 0

  async function gasFor(call: PqCall) {
    if (call.gas) return call.gas
    for (let i = 0; ; i++) {
      try {
        const g = await pub.estimateContractGas({ ...call, account } as never)
        return (g * 13n) / 10n + 50_000n
      } catch (e) {
        if (i >= 3 || !/nonce|state|header|not found/i.test(String(e))) throw e
        await sleep(2000)
      }
    }
  }

  // every call in `calls` must be independent of the others: they land in the same block
  async function send(calls: PqCall[]): Promise<TransactionReceipt[]> {
    if (!calls.length) return []
    const gas = await Promise.all(calls.map(gasFor))
    const hashes = await lock(async () => {
      // the public RPC is load balanced: right after a round, some nodes still report the old
      // pending count. Never go below the last nonce handed out (kept across serverless
      // instances by opts.nonces), and move a single call up when its nonce turns out taken.
      const pending = await pub.getTransactionCount({ address: account.address, blockTag: 'pending' })
      let n = Math.max(pending, next, (await opts.nonces?.get().catch(() => 0)) ?? 0)
      const sent: Hex[] = []
      try {
        for (const [i, call] of calls.entries()) {
          for (let attempt = 0; ; attempt++) {
            try {
              sent.push(await wallet.writeContract({ ...call, account, chain: network.chain, gas: gas[i], nonce: n } as never))
              n++
              break
            } catch (e) {
              if (attempt >= 12 || !/nonce|underpriced|already known/i.test(String(e))) throw e
              // a lagging node can be several transactions behind: ask again and jump past it
              const fresh = await pub.getTransactionCount({ address: account.address, blockTag: 'pending' }).catch(() => 0)
              n = Math.max(n + 1, fresh)
              await sleep(500)
            }
          }
        }
      } finally {
        next = n
        await opts.nonces?.set(n).catch(() => null)
      }
      return sent
    })
    const receipts = await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash, timeout: 180_000 })))
    receipts.forEach((r, i) => {
      if (r.status !== 'success') throw new Error(`${calls[i].functionName} reverted: ${r.transactionHash}`)
    })
    return receipts
  }

  // why a call would revert, by the contract's own error name; null when it would succeed
  async function refusal(call: PqCall): Promise<string | null> {
    try {
      await pub.simulateContract({ ...call, account } as never)
      return null
    } catch (e) {
      const err = e as { cause?: { data?: { errorName?: string } }; shortMessage?: string }
      return err.cause?.data?.errorName ?? err.shortMessage ?? 'reverted'
    }
  }

  // registers any of `keys` that the verifier does not know yet, all parts in one round
  async function registerKeys(d: Deployment, keys: Uint8Array[]) {
    const missing: Uint8Array[] = []
    for (const k of keys) {
      const known = await pub.readContract({ address: d.verifier, abi: pqVerifierAbi, functionName: 'isRegistered', args: [keyIdOf(k)] })
      if (!known) missing.push(k)
    }
    const calls = missing.flatMap((k) => [0n, 1n, 2n].map((part): PqCall => ({ address: d.verifier, abi: pqVerifierAbi as Abi, functionName: 'register', args: [toHexBytes(k), part], gas: 12_000_000n })))
    // a part takes up to 10M gas, more than half of what a smaller chain's block holds, but unmined
    // calls simply wait for the next block; rounds of six keep the queue short
    const receipts: TransactionReceipt[] = []
    for (let i = 0; i < calls.length; i += 6) receipts.push(...(await send(calls.slice(i, i + 6))))
    return receipts
  }

  return { network, account, pub, wallet, send, refusal, registerKeys }
}

const toHexBytes = (b: Uint8Array) => `0x${Buffer.from(b).toString('hex')}` as Hex

// ---- digests for each signed action, with the nonce rule the contract uses ----

export async function nonceOf(pub: PublicClient, d: Deployment, where: 'registry' | 'vault', signer: Hex) {
  return where === 'registry'
    ? pub.readContract({ address: d.registry, abi: ownerRegistryAbi, functionName: 'nonces', args: [signer] })
    : pub.readContract({ address: d.vault, abi: mandateVaultAbi, functionName: 'nonces', args: [signer] })
}

export const digests = {
  enroll: (d: Deployment, ownerId: Hex) => actionDigest({ chainId: d.chainId, target: d.registry, action: 'enroll', signer: ownerId, nonce: 0n, fields: fieldsFor('enroll') }),
  merchantEnroll: (d: Deployment, merchantId: Hex, payTo: Address, hostHash: Hex) =>
    actionDigest({ chainId: d.chainId, target: d.registry, action: 'merchant-enroll', signer: merchantId, nonce: 0n, fields: fieldsFor('merchant-enroll', { payTo, hostHash }) }),
  approveMerchant: (d: Deployment, governorId: Hex, nonce: bigint, merchantId: Hex, active: boolean) =>
    actionDigest({ chainId: d.chainId, target: d.registry, action: 'approve-merchant', signer: governorId, nonce, fields: fieldsFor('approve-merchant', { merchantId, active }) }),
  report: (d: Deployment, merchantId: Hex, nonce: bigint, ownerId: Hex, reasonHash: Hex) =>
    actionDigest({ chainId: d.chainId, target: d.registry, action: 'report', signer: merchantId, nonce, fields: fieldsFor('report', { ownerId, reasonHash }) }),
  bindAgent: (d: Deployment, agentId: Hex, ownerId: Hex) => actionDigest({ chainId: d.chainId, target: d.vault, action: 'bind-agent', signer: agentId, nonce: 0n, fields: fieldsFor('bind-agent', { ownerId }) }),
  issue: (d: Deployment, ownerId: Hex, nonce: bigint, m: { agentId: Hex; nameNode: Hex; cap: bigint; expiry: bigint; merchantIds: readonly Hex[]; sessionKey: Address }) =>
    actionDigest({ chainId: d.chainId, target: d.vault, action: 'issue', signer: ownerId, nonce, fields: fieldsFor('issue', m) }),
  revoke: (d: Deployment, ownerId: Hex, nonce: bigint, agentId: Hex) => actionDigest({ chainId: d.chainId, target: d.vault, action: 'revoke', signer: ownerId, nonce, fields: fieldsFor('revoke', { agentId }) }),
}

// ---- calls ----

export const calls = {
  // the registry and the vault pull USDC from the caller, so they need its allowance once
  approve: (token: Address, spender: Address, amount: bigint): PqCall => ({ address: token, abi: erc20Abi as Abi, functionName: 'approve', args: [spender, amount] }),
  enroll: (d: Deployment, ownerId: Hex, sig: Hex, bond: bigint): PqCall => ({ address: d.registry, abi: ownerRegistryAbi as Abi, functionName: 'enroll', args: [ownerId, bond, sig] }),
  deposit: (d: Deployment, agentId: Hex, amount: bigint): PqCall => ({ address: d.vault, abi: mandateVaultAbi as Abi, functionName: 'deposit', args: [agentId, amount] }),
  issue: (d: Deployment, ownerId: Hex, m: { agentId: Hex; nameNode: Hex; cap: bigint; expiry: bigint; merchantIds: readonly Hex[]; sessionKey: Address }, ownerSig: Hex, bindSig: Hex | '0x'): PqCall => ({
    address: d.vault, abi: mandateVaultAbi as Abi, functionName: 'issue', args: [ownerId, m.agentId, m.nameNode, m.cap, m.expiry, m.merchantIds, m.sessionKey, ownerSig, bindSig],
  }),
  revoke: (d: Deployment, ownerId: Hex, agentId: Hex, sig: Hex): PqCall => ({ address: d.vault, abi: mandateVaultAbi as Abi, functionName: 'revoke', args: [ownerId, agentId, sig] }),
  report: (d: Deployment, merchantId: Hex, ownerId: Hex, reasonHash: Hex, sig: Hex): PqCall => ({ address: d.registry, abi: ownerRegistryAbi as Abi, functionName: 'report', args: [merchantId, ownerId, reasonHash, sig] }),
  finalizeBan: (d: Deployment, ownerId: Hex): PqCall => ({ address: d.registry, abi: ownerRegistryAbi as Abi, functionName: 'finalizeBan', args: [ownerId] }),
  claim: (d: Deployment, payTo: Address): PqCall => ({ address: d.registry, abi: ownerRegistryAbi as Abi, functionName: 'claim', args: [payTo] }),
  openTab: (d: Deployment, agentId: Hex, tabNonce: bigint, merchantId: Hex, amount: bigint, expiry: number, sig: Hex): PqCall => ({
    address: d.vault, abi: mandateVaultAbi as Abi, functionName: 'openTab', args: [agentId, tabNonce, merchantId, amount, BigInt(expiry), sig],
  }),
  refundTab: (d: Deployment, tabId: Hex): PqCall => ({ address: d.vault, abi: mandateVaultAbi as Abi, functionName: 'refundTab', args: [tabId] }),
  closeTab: (d: Deployment, tabId: Hex, cumulative: bigint, sig: Hex): PqCall => ({ address: d.vault, abi: mandateVaultAbi as Abi, functionName: 'closeTab', args: [tabId, cumulative, sig] }),
}
