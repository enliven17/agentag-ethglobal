import type { Request, RequestHandler } from 'express'
import { verifyMessage, type Address } from 'viem'
import { agentMessage, hederaEvmAddress, pqVerify, toJSON, verifyAgent, type Verdict } from '@agentag/core'

export type AgentagOptions = {
  mandateAddress: Address
  topicId: string
  host: string
  amount: bigint | ((req: Request) => bigint)
  rpcUrl?: string
  maxSkewSeconds?: number
  verifyOptions?: Record<string, unknown>
  verify?: typeof verifyAgent
}

export function agentag(options: AgentagOptions): RequestHandler {
  const verify = options.verify ?? verifyAgent
  const maxSkew = options.maxSkewSeconds ?? 300

  return async (req, res, next) => {
    const name = req.header('x-agent-name')
    const sig = req.header('x-agent-sig') as `0x${string}` | undefined
    const ts = req.header('x-agent-ts')
    if (!name || !sig || !ts) {
      res.status(401).json({ error: 'agent identity required', headers: ['x-agent-name', 'x-agent-sig', 'x-agent-ts'] })
      return
    }
    // a non-numeric timestamp would make the skew test NaN and pass it
    if (!/^\d{1,12}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > maxSkew) {
      res.status(401).json({ error: 'stale signature' })
      return
    }
    try {
      const verdict = await verify({
        ...options.verifyOptions,
        name,
        mandateAddress: options.mandateAddress,
        topicId: options.topicId,
        host: options.host,
        amount: typeof options.amount === 'function' ? options.amount(req) : options.amount,
        rpcUrl: options.rpcUrl,
      })
      const message = agentMessage(name, req.method, req.originalUrl.split('?')[0], ts)
      const signed = !!verdict.address && (await verifyMessage({ address: verdict.address, message, signature: sig }).catch(() => false))
      const b = (h: string) => Buffer.from(req.header(h) ?? '', 'base64')
      const pqSigned = pqVerify(verdict.pq, b('x-agent-pq-key'), message, b('x-agent-pq-sig'))
      verdict.checks.unshift(
        { id: 'key', ok: signed, label: 'Request signed by the agent key' },
        { id: 'pq-key', ok: pqSigned, label: 'Request signed by its post-quantum key' },
      )
      verdict.allowed &&= signed && pqSigned
      if (!verdict.allowed) {
        res.status(403).type('json').send(toJSON({ error: 'agent not trusted', verdict }))
        return
      }
      res.locals.agentag = verdict
      next()
    } catch {
      res.status(502).json({ error: 'could not verify agent' })
    }
  }
}

// The payment account must belong to the wallet resolved from the agent's name
export async function payerIsAgent(payerAccountId: string, verdict: Verdict | null | undefined): Promise<boolean> {
  if (!verdict?.address || !payerAccountId) return false
  return (await hederaEvmAddress(payerAccountId)) === verdict.address.toLowerCase()
}
