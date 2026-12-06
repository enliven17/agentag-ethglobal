import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from 'viem'

export const TAG = keccak256(toHex('agentag.v2'))

export const ACTIONS = {
  enroll: keccak256(toHex('enroll')),
  'merchant-enroll': keccak256(toHex('merchant-enroll')),
  'approve-merchant': keccak256(toHex('approve-merchant')),
  report: keccak256(toHex('report')),
  'bind-agent': keccak256(toHex('bind-agent')),
  issue: keccak256(toHex('issue')),
  revoke: keccak256(toHex('revoke')),
  'withdraw-agent': keccak256(toHex('withdraw-agent')),
  pay: keccak256(toHex('pay')),
} as const

export type Action = keyof typeof ACTIONS

type FieldArgs =
  | [action: 'enroll']
  | [action: 'merchant-enroll', fields: { payTo: Address, hostHash: Hex }]
  | [action: 'approve-merchant', fields: { merchantId: Hex, active: boolean }]
  | [action: 'report', fields: { ownerId: Hex, reasonHash: Hex }]
  | [action: 'bind-agent', fields: { ownerId: Hex }]
  | [action: 'issue', fields: { agentId: Hex, nameNode: Hex, cap: bigint, expiry: bigint, merchantIds: readonly Hex[] }]
  | [action: 'revoke', fields: { agentId: Hex }]
  | [action: 'withdraw-agent', fields: { agentId: Hex, to: Address, amount: bigint }]
  | [action: 'pay', fields: { merchantId: Hex, amount: bigint }]

export function fieldsFor(...args: FieldArgs): Hex {
  switch (args[0]) {
    case 'enroll':
      return '0x'
    case 'merchant-enroll':
      return encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [args[1].payTo, args[1].hostHash])
    case 'approve-merchant':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bool' }], [args[1].merchantId, args[1].active])
    case 'report':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [args[1].ownerId, args[1].reasonHash])
    case 'bind-agent':
      return encodeAbiParameters([{ type: 'bytes32' }], [args[1].ownerId])
    case 'issue':
      return encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }, { type: 'bytes32[]' }],
        [args[1].agentId, args[1].nameNode, args[1].cap, args[1].expiry, args[1].merchantIds],
      )
    case 'revoke':
      return encodeAbiParameters([{ type: 'bytes32' }], [args[1].agentId])
    case 'withdraw-agent':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [args[1].agentId, args[1].to, args[1].amount])
    case 'pay':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }], [args[1].merchantId, args[1].amount])
  }
}

export function actionDigest({ chainId, target, action, signer, nonce, fields }: {
  chainId: number | bigint
  target: Address
  action: Action
  signer: Hex
  nonce: number | bigint
  fields: Hex
}): Hex {
  return keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'bytes32' }],
    [TAG, BigInt(chainId), target, ACTIONS[action], signer, BigInt(nonce), keccak256(fields)],
  ))
}
