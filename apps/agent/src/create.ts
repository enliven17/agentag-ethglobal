import { AccountCreateTransaction, Client, Hbar, PrivateKey } from '@hiero-ledger/sdk'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

// Creates an agent key and a Hedera account aliased to the same EVM address
const operator = Client.forTestnet().setOperator(process.env.HEDERA_OPERATOR_ID!, PrivateKey.fromStringECDSA(process.env.HEDERA_OPERATOR_KEY!))
const hex = generatePrivateKey()
const key = PrivateKey.fromStringECDSA(hex.slice(2))
const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(key).setInitialBalance(new Hbar(Number(process.argv[2] ?? 5))).execute(operator)
const { accountId } = await tx.getReceipt(operator)
console.log(`AGENT_PRIVATE_KEY=${hex}\nAGENT_HEDERA_ID=${accountId}\n# EVM address ${privateKeyToAccount(hex).address}`)
process.exit(0)
