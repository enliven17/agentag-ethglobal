import { encodeFunctionData, keccak256, parseAbi, parseEventLogs, stringToHex, toBytes, toHex, zeroAddress, zeroHash, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'

// ENSv2 on Sepolia, from ensdomains/contracts-v2 tag sepolia-deployment-2026-09-15.
// v2 gives every name its own registry and resolver: we deploy one resolver for all our records
// and one registry under the parent name, so the agent subnames live in contracts this wallet controls.
export const ENS = {
  registrar: '0xabe76f6c8dfced81aa5a2bb8034202a7136b94ca',
  registry: '0x657ea849311d3d5823348dded7c2aaafb3ede09e',
  oracle: '0x9b0b9c65bdaf9794ff7697e4dcfb1f50581072bb',
  factory: '0x9e726eb570beb6bceb495ab8cda7df517d4e841c',
  resolverImpl: '0x14f09fd05d4585759e54844dc9b00147131cf243',
  registryImpl: '0xa80338aaa8d23831cea25e858d1774534abb0263',
  usdc: '0x16f95D91DBa7dA3Aca778Ec053dF0FF6C6A8aA8e', // faucet MockUSDC the live oracle accepts
} as const

const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n
const MAX_EXPIRY = (1n << 64n) - 1n
const COIN_ETH = 60n

const registrarAbi = parseAbi([
  'function isAvailable(string label) view returns (bool)',
  'function MIN_COMMITMENT_AGE() view returns (uint64)',
  'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer)',
])
const registryAbi = parseAbi([
  'function getSubregistry(string label) view returns (address)',
  'function getResolver(string label) view returns (address)',
  'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)',
])
const oracleAbi = parseAbi(['function getRegisterPrice(string label, uint64 available, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)'])
const erc20Abi = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 value) returns (bool)', 'function balanceOf(address) view returns (uint256)'])
const factoryAbi = parseAbi(['function deployProxy(address implementation, uint256 salt, bytes data)', 'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)'])
const initResolverAbi = parseAbi(['function initialize((address, uint256)[] grants, bytes[] calls)'])
const initRegistryAbi = parseAbi(['function initialize((address, uint256)[] grants)'])
const resolverAbi = parseAbi([
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function setText(bytes name, string key, string value)',
  'function multicall(bytes[] calls) returns (bytes[])',
])

type Clients = { pub: PublicClient; wallet: WalletClient & { account: { address: Address } } }

async function send(c: Clients, req: Record<string, unknown>) {
  const { request } = await c.pub.simulateContract({ ...req, account: c.wallet.account } as never)
  const hash = await c.wallet.writeContract(request as never)
  const receipt = await c.pub.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`)
  return receipt
}

// DNS wire format, what v2 resolvers key their records by
export function dnsEncode(name: string): Hex {
  const parts = name.split('.').flatMap((l) => {
    const b = toBytes(l)
    return [b.length, ...b]
  })
  return toHex(new Uint8Array([...parts, 0]))
}

async function deployProxy(c: Clients, impl: Address, data: Hex): Promise<Address> {
  const salt = BigInt(keccak256(stringToHex(`${c.wallet.account.address}${Date.now()}`)))
  const receipt = await send(c, { address: ENS.factory, abi: factoryAbi, functionName: 'deployProxy', args: [impl, salt, data] })
  const [log] = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: receipt.logs })
  return log.args.proxyAddress
}

export const deployResolver = (c: Clients) =>
  deployProxy(c, ENS.resolverImpl, encodeFunctionData({ abi: initResolverAbi, functionName: 'initialize', args: [[[c.wallet.account.address, ALL_ROLES]], []] }))

export const deployRegistry = (c: Clients) =>
  deployProxy(c, ENS.registryImpl, encodeFunctionData({ abi: initRegistryAbi, functionName: 'initialize', args: [[[c.wallet.account.address, ALL_ROLES]]] }))

// Registers label.eth for a year through commit and reveal, paid in faucet USDC. Skips if it is already ours.
export async function registerEth(c: Clients, label: string, subregistry: Address, resolver: Address, log: (s: string) => void) {
  const current = await c.pub.readContract({ address: ENS.registry, abi: registryAbi, functionName: 'getSubregistry', args: [label] })
  if (current.toLowerCase() === subregistry.toLowerCase()) return log(`${label}.eth already yours`)
  if (!(await c.pub.readContract({ address: ENS.registrar, abi: registrarAbi, functionName: 'isAvailable', args: [label] })))
    throw new Error(`${label}.eth is taken. Set ENS_PARENT_LABEL in .env to another label.`)

  const me = c.wallet.account.address
  const duration = 365n * 86400n
  const [base, premium] = await c.pub.readContract({ address: ENS.oracle, abi: oracleAbi, functionName: 'getRegisterPrice', args: [label, MAX_EXPIRY, duration, ENS.usdc] })
  const price = base + premium
  const balance = await c.pub.readContract({ address: ENS.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [me] })
  if (balance < price) await send(c, { address: ENS.usdc, abi: erc20Abi, functionName: 'mint', args: [me, price - balance + 1_000_000n] })
  await send(c, { address: ENS.usdc, abi: erc20Abi, functionName: 'approve', args: [ENS.registrar, price] })

  const secret = keccak256(toBytes(`${label}${Date.now()}`))
  const args = [label, me, secret, subregistry, resolver, duration] as const
  const commitment = await c.pub.readContract({ address: ENS.registrar, abi: registrarAbi, functionName: 'makeCommitment', args: [...args, zeroHash] })
  const committed = await send(c, { address: ENS.registrar, abi: registrarAbi, functionName: 'commit', args: [commitment] })
  const minAge = await c.pub.readContract({ address: ENS.registrar, abi: registrarAbi, functionName: 'MIN_COMMITMENT_AGE' })
  const readyAt = (await c.pub.getBlock({ blockNumber: committed.blockNumber })).timestamp + minAge + 2n
  log(`committed, waiting about ${minAge}s for the chain to pass it`)
  // wait on chain time, not wall time: public RPCs can lag a block or two behind
  for (let i = 0; i < 40; i++) {
    if ((await c.pub.getBlock()).timestamp >= readyAt) break
    await new Promise((r) => setTimeout(r, 6000))
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await send(c, { address: ENS.registrar, abi: registrarAbi, functionName: 'register', args: [...args, ENS.usdc, zeroHash] })
      break
    } catch (e) {
      if (attempt >= 4 || !String((e as Error).message).includes('0x6be614e3')) throw e // CommitmentTooNew
      await new Promise((r) => setTimeout(r, 12000))
    }
  }
  log(`registered ${label}.eth`)
}

// Creates label under the parent's registry, pointing at our resolver
export async function makeSubname(c: Clients, parentRegistry: Address, label: string, resolver: Address) {
  const current = await c.pub.readContract({ address: parentRegistry, abi: registryAbi, functionName: 'getResolver', args: [label] })
  if (current.toLowerCase() === resolver.toLowerCase()) return
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 365 * 86400)
  await send(c, { address: parentRegistry, abi: registryAbi, functionName: 'register', args: [label, c.wallet.account.address, zeroAddress, resolver, ALL_ROLES, expiry] })
}

// Writes an address and text records in one transaction
export async function setRecords(c: Clients, resolver: Address, name: string, records: { addr?: Address; text?: Record<string, string> }) {
  const dns = dnsEncode(name)
  const calls: Hex[] = []
  if (records.addr) calls.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setAddress', args: [dns, COIN_ETH, records.addr] }))
  for (const [k, v] of Object.entries(records.text ?? {})) calls.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns, k, v] }))
  if (calls.length) await send(c, { address: resolver, abi: resolverAbi, functionName: 'multicall', args: [calls] })
}
