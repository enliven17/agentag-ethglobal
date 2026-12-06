// The agent writes its own ENS record with its own key, by the right its owner delegated on the
// agent's resolver. Usage: pnpm --filter agent status "message" [key]
// A key the owner did not delegate (try agent-owner or addr) is refused by the resolver.
import { createPublicClient, createWalletClient, http, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { chain, dnsName, KEYS, resolverOf, resolverRolesAbi } from '@agentag/core'

const env = (k: string) => {
  const v = process.env[k]
  if (!v) throw new Error(`${k} is required`)
  return v
}
const name = env('AGENT_ENS_NAME')
const message = process.argv[2] ?? `Online, last check ${new Date().toISOString()}`
const key = process.argv[3] ?? KEYS.status
const account = privateKeyToAccount(env('AGENT_PRIVATE_KEY') as Hex)
const transport = http(process.env.SEPOLIA_RPC_URL)
const pub = createPublicClient({ chain, transport })
const wallet = createWalletClient({ chain, transport, account })

const resolver = await resolverOf(pub as never, name)
if (!resolver) throw new Error(`${name} has no resolver`)
console.log(`${name} (${account.address}) sets ${key} on ${resolver}`)
try {
  const { request } = await pub.simulateContract({ account, address: resolver, abi: resolverRolesAbi, functionName: 'setText', args: [dnsName(name), key, message] })
  const hash = await wallet.writeContract(request)
  const receipt = await pub.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') throw new Error(`reverted: ${hash}`)
  console.log(`done: https://sepolia.etherscan.io/tx/${hash}`)
} catch (e) {
  console.log(`refused: the owner did not delegate ${key} to this agent (${(e as { shortMessage?: string }).shortMessage ?? 'reverted'})`)
  process.exitCode = 1
}
