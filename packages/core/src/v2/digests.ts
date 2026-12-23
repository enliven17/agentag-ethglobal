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
  unbond: keccak256(toHex('unbond')),
  'withdraw-bond': keccak256(toHex('withdraw-bond')),
  appeal: keccak256(toHex('appeal')),
  resolve: keccak256(toHex('resolve')),
  'approve-attester': keccak256(toHex('approve-attester')),
  attest: keccak256(toHex('attest')),
  'open-tab': keccak256(toHex('open-tab')),
  voucher: keccak256(toHex('voucher')),
} as const

export type Action = keyof typeof ACTIONS

type FieldArgs =
  | [action: 'enroll']
  | [action: 'merchant-enroll', fields: { payTo: Address, hostHash: Hex }]
  | [action: 'approve-merchant', fields: { merchantId: Hex, active: boolean }]
  | [action: 'report', fields: { ownerId: Hex, reasonHash: Hex }]
  | [action: 'bind-agent', fields: { ownerId: Hex }]
  | [action: 'issue', fields: { agentId: Hex, nameNode: Hex, cap: bigint, expiry: bigint, merchantIds: readonly Hex[], sessionKey: Address }]
  | [action: 'revoke', fields: { agentId: Hex }]
  | [action: 'withdraw-agent', fields: { agentId: Hex, to: Address, amount: bigint }]
  | [action: 'pay', fields: { merchantId: Hex, amount: bigint }]
  | [action: 'unbond']
  | [action: 'withdraw-bond', fields: { to: Address }]
  | [action: 'appeal']
  | [action: 'resolve', fields: { ownerId: Hex, upheld: boolean }]
  | [action: 'approve-attester', fields: { attesterId: Hex, active: boolean }]
  | [action: 'attest', fields: { ownerId: Hex, nullifier: Hex }]
  | [action: 'open-tab', fields: { merchantId: Hex, amount: bigint, expiry: bigint }]
  | [action: 'voucher', fields: { tabId: Hex, cumulative: bigint }]

export function fieldsFor(...args: FieldArgs): Hex {
  switch (args[0]) {
    case 'enroll':
    case 'unbond':
    case 'appeal':
      return '0x'
    case 'withdraw-bond':
      return encodeAbiParameters([{ type: 'address' }], [args[1].to])
    case 'resolve':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bool' }], [args[1].ownerId, args[1].upheld])
    case 'approve-attester':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bool' }], [args[1].attesterId, args[1].active])
    case 'attest':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [args[1].ownerId, args[1].nullifier])
    case 'open-tab':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }], [args[1].merchantId, args[1].amount, args[1].expiry])
    case 'voucher':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }], [args[1].tabId, args[1].cumulative])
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
        [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint128' }, { type: 'uint64' }, { type: 'bytes32[]' }, { type: 'address' }],
        [args[1].agentId, args[1].nameNode, args[1].cap, args[1].expiry, args[1].merchantIds, args[1].sessionKey],
      )
    case 'revoke':
      return encodeAbiParameters([{ type: 'bytes32' }], [args[1].agentId])
    case 'withdraw-agent':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [args[1].agentId, args[1].to, args[1].amount])
    case 'pay':
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint128' }], [args[1].merchantId, args[1].amount])
  }
}

export const tabIdOf = (agentId: Hex, tabNonce: bigint): Hex =>
  keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [agentId, tabNonce]))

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
