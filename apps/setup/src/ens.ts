import { encodeFunctionData, keccak256, parseAbi, toBytes, zeroAddress, zeroHash, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { namehash } from 'viem/ens'

// ENS on Sepolia, from ensdomains/ens-contracts deployments/sepolia
export const ENS = {
  registry: '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e',
  controller: '0xfb3cE5D01e0f33f41DbB39035dB9745962F1f968',
  resolver: '0xE99638b40E4Fff0129D56f03b55b6bbC4BBE49b5',
  wrapper: '0x0635513f179D50A207757E05759CbD106d7dFcE8',
} as const

const controllerAbi = parseAbi([
  'struct Registration { string label; address owner; uint256 duration; bytes32 secret; address resolver; bytes[] data; uint8 reverseRecord; bytes32 referrer; }',
  'function available(string label) view returns (bool)',
  'function rentPrice(string label, uint256 duration) view returns ((uint256 base, uint256 premium))',
  'function minCommitmentAge() view returns (uint256)',
  'function makeCommitment(Registration registration) pure returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function register(Registration registration) payable',
])
const registryAbi = parseAbi([
  'function owner(bytes32 node) view returns (address)',
  'function setSubnodeRecord(bytes32 node, bytes32 label, address owner, address resolver, uint64 ttl)',
])
const wrapperAbi = parseAbi(['function setSubnodeRecord(bytes32 parentNode, string label, address owner, address resolver, uint64 ttl, uint32 fuses, uint64 expiry) returns (bytes32)'])
const resolverAbi = parseAbi([
  'function setAddr(bytes32 node, address a)',
  'function setText(bytes32 node, string key, string value)',
  'function multicall(bytes[] data) returns (bytes[])',
])

type Clients = { pub: PublicClient; wallet: WalletClient & { account: { address: Address } } }

async function send(c: Clients, req: Record<string, unknown>) {
  const { request } = await c.pub.simulateContract({ ...req, account: c.wallet.account } as never)
  const hash = await c.wallet.writeContract(request as never)
  const receipt = await c.pub.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`)
  return hash
}

// Registers label.eth for a year with commit and reveal. Skips if this wallet already owns it.
export async function registerEth(c: Clients, label: string, log: (s: string) => void) {
  const node = namehash(`${label}.eth`)
  if (await ownsName(c, node)) return log(`${label}.eth already yours`)
  if (!(await c.pub.readContract({ address: ENS.controller, abi: controllerAbi, functionName: 'available', args: [label] })))
    throw new Error(`${label}.eth is taken. Set ENS_PARENT_LABEL in .env to another label.`)

  const duration = 365n * 86400n
  const reg = { label, owner: c.wallet.account.address, duration, secret: keccak256(toBytes(`${label}${Date.now()}`)), resolver: ENS.resolver, data: [] as Hex[], reverseRecord: 0, referrer: zeroHash }
  const commitment = await c.pub.readContract({ address: ENS.controller, abi: controllerAbi, functionName: 'makeCommitment', args: [reg] })
  await send(c, { address: ENS.controller, abi: controllerAbi, functionName: 'commit', args: [commitment] })
  const wait = Number(await c.pub.readContract({ address: ENS.controller, abi: controllerAbi, functionName: 'minCommitmentAge' })) + 8
  log(`committed, waiting ${wait}s before registering`)
  await new Promise((r) => setTimeout(r, wait * 1000))
  const price = await c.pub.readContract({ address: ENS.controller, abi: controllerAbi, functionName: 'rentPrice', args: [label, duration] })
  // pay a little over the quote; the controller refunds the difference
  const value = ((price.base + price.premium) * 11n) / 10n
  await send(c, { address: ENS.controller, abi: controllerAbi, functionName: 'register', args: [reg], value })
  log(`registered ${label}.eth`)
}

async function ownsName(c: Clients, node: Hex) {
  const owner = await c.pub.readContract({ address: ENS.registry, abi: registryAbi, functionName: 'owner', args: [node] })
  if (owner.toLowerCase() === c.wallet.account.address.toLowerCase()) return true
  if (owner.toLowerCase() !== ENS.wrapper.toLowerCase()) return false
  const wrapped = await c.pub.readContract({ address: ENS.wrapper, abi: parseAbi(['function ownerOf(uint256 id) view returns (address)']), functionName: 'ownerOf', args: [BigInt(node)] })
  return wrapped.toLowerCase() === c.wallet.account.address.toLowerCase()
}

// Creates sub.parent owned by this wallet, works for wrapped and unwrapped parents
export async function makeSubname(c: Clients, parent: string, label: string) {
  const parentNode = namehash(parent)
  if (await ownsName(c, namehash(`${label}.${parent}`))) return
  const wrapped = (await c.pub.readContract({ address: ENS.registry, abi: registryAbi, functionName: 'owner', args: [parentNode] })).toLowerCase() === ENS.wrapper.toLowerCase()
  const me = c.wallet.account.address
  if (wrapped) await send(c, { address: ENS.wrapper, abi: wrapperAbi, functionName: 'setSubnodeRecord', args: [parentNode, label, me, ENS.resolver, 0n, 0, 0n] })
  else await send(c, { address: ENS.registry, abi: registryAbi, functionName: 'setSubnodeRecord', args: [parentNode, keccak256(toBytes(label)), me, ENS.resolver, 0n] })
}

// Writes an address and text records to the public resolver in one transaction
export async function setRecords(c: Clients, name: string, records: { addr?: Address; text?: Record<string, string> }) {
  const node = namehash(name)
  const calls: Hex[] = []
  if (records.addr && records.addr !== zeroAddress) calls.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setAddr', args: [node, records.addr] }))
  for (const [k, v] of Object.entries(records.text ?? {})) calls.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [node, k, v] }))
  if (calls.length) await send(c, { address: ENS.resolver, abi: resolverAbi, functionName: 'multicall', args: [calls] })
}
