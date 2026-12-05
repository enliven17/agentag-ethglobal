import { Client, PrivateKey, TopicCreateTransaction, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk'

export function operator() {
  const id = process.env.HEDERA_OPERATOR_ID
  const key = process.env.HEDERA_OPERATOR_KEY
  if (!id || !key) throw new Error('HEDERA_OPERATOR_ID and HEDERA_OPERATOR_KEY are required')
  return Client.forTestnet().setOperator(id, PrivateKey.fromStringECDSA(key))
}

export async function submit(topicId: string, body: object) {
  const tx = await new TopicMessageSubmitTransaction({ topicId, message: JSON.stringify(body) }).execute(operator())
  return tx.transactionId.toString()
}

export async function createTopic(memo: string) {
  const client = operator()
  const receipt = await (await new TopicCreateTransaction().setTopicMemo(memo).execute(client)).getReceipt(client)
  return receipt.topicId!.toString()
}
