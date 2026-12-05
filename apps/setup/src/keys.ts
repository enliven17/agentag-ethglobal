import { randomBytes } from 'node:crypto'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { readEnv, setEnv } from './env.ts'

// One secp256k1 key does the setup work on both chains: it deploys and relays on Sepolia,
// owns the ENS name, and is the Hedera operator and merchant (its EVM address becomes a Hedera account when funded).
const env = readEnv()
const fresh: Record<string, string> = {}
let key = env.RELAYER_PRIVATE_KEY as `0x${string}`
if (!key) {
  key = generatePrivateKey()
  fresh.RELAYER_PRIVATE_KEY = key
  fresh.HEDERA_OPERATOR_KEY = key.slice(2)
}
if (!env.REPORT_TOKEN) fresh.REPORT_TOKEN = randomBytes(24).toString('hex')
if (!env.INGEST_SECRET) fresh.INGEST_SECRET = randomBytes(24).toString('hex')
if (Object.keys(fresh).length) setEnv(fresh)

const address = privateKeyToAccount(key).address
console.log(`
${fresh.RELAYER_PRIVATE_KEY ? 'New wallet written to .env' : 'Wallet already in .env'}

  Address  ${address}

Fund this one address:
  Sepolia ETH, about 0.1    https://cloud.google.com/application/web3/faucet/ethereum/sepolia
  Hedera testnet HBAR, 100  https://portal.hedera.com/faucet  (paste the address above)

Then run: pnpm onchain
`)
