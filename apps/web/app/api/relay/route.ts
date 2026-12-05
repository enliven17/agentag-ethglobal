import { createWalletClient, createPublicClient, http, isAddress, isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { sepolia } from 'viem/chains'
import { mandateAbi } from '@ethglobal/core'
import { serverEnv } from '@/lib/env'
import { relayAllowed } from '@/lib/db'
import { allow, clientIp, tooMany } from '@/lib/limit'
import { keccak256, encodeAbiParameters } from 'viem'

export const dynamic = 'force-dynamic'

const b32 = (v: unknown): v is `0x${string}` => typeof v === 'string' && isHex(v) && v.length === 66
const uint = (v: unknown) => typeof v === 'string' && /^\d{1,30}$/.test(v)

function parseAuth(a: any) {
  if (!a || !b32(a.r) || !b32(a.s) || !uint(a.challengeIndex) || !uint(a.typeIndex) || !isHex(a.authenticatorData) || typeof a.clientDataJSON !== 'string' || a.clientDataJSON.length > 2048) return null
  return { r: a.r, s: a.s, challengeIndex: BigInt(a.challengeIndex), typeIndex: BigInt(a.typeIndex), authenticatorData: a.authenticatorData, clientDataJSON: a.clientDataJSON }
}

// Submits a passkey-signed mandate so owners never need gas. The contract checks the signature;
// simulating first means a bad signature costs the relayer nothing.
export async function POST(req: Request) {
  const ip = clientIp(req)
  if (!allow(`relay:${ip}`, 3, 60_000)) return tooMany(60)
  const env = serverEnv()
  if (!env.relayerKey) return Response.json({ error: 'relayer is not configured' }, { status: 503 })
  const body = await req.json().catch(() => null)
  const auth = parseAuth(body?.auth)
  if (!body || !b32(body.qx) || !b32(body.qy) || !isAddress(body.agent) || !auth) return Response.json({ error: 'malformed request' }, { status: 400 })

  const owner = keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [body.qx, body.qy]))
  if (!(await relayAllowed(ip, owner))) return tooMany(3600)

  const account = privateKeyToAccount(env.relayerKey)
  const pub = createPublicClient({ chain: sepolia, transport: http(env.rpcUrl) })
  const wallet = createWalletClient({ account, chain: sepolia, transport: http(env.rpcUrl) })

  try {
    let hash: `0x${string}`
    if (body.action === 'issue') {
      if (!uint(body.cap) || !uint(body.expiry) || typeof body.scope !== 'string' || body.scope.length > 512) return Response.json({ error: 'malformed mandate' }, { status: 400 })
      const { request } = await pub.simulateContract({ account, address: env.mandate, abi: mandateAbi, functionName: 'issue', args: [body.qx, body.qy, body.agent, BigInt(body.cap), BigInt(body.expiry), body.scope, auth] })
      hash = await wallet.writeContract(request)
    } else if (body.action === 'revoke') {
      const { request } = await pub.simulateContract({ account, address: env.mandate, abi: mandateAbi, functionName: 'revoke', args: [body.qx, body.qy, body.agent, auth] })
      hash = await wallet.writeContract(request)
    } else {
      return Response.json({ error: 'unknown action' }, { status: 400 })
    }
    const receipt = await pub.waitForTransactionReceipt({ hash })
    return Response.json({ hash, status: receipt.status })
  } catch (err: any) {
    console.error('relay failed', err)
    return Response.json({ error: err?.shortMessage ?? 'transaction failed' }, { status: 422 })
  }
}
