// /v2/signal: the paid endpoint. Checking the agent, taking the payment and settling tabs is all
// @agentag/guard, the same code any other merchant installs. This file only plugs in our database,
// our relayer and the thing being sold.
import type { Request, Response } from 'express'
import { toJSON } from '@agentag/core'
import { createTabGate, memoryLock, type PaidLocals } from '@agentag/guard/tabs'
import { TAB_TTL, V2_CONFIG as cfg } from 'setup/v2/config'
import { sql, withLock } from '../db.ts'
import { chain, chainIds, deployment, merchant, verify } from './state.ts'
import { tabDb } from './tabs-db.ts'

let gate: ReturnType<typeof createTabGate> | null = null
export const tabs = () =>
  (gate ??= createTabGate({
    merchantId: merchant().keyId,
    price: cfg.price,
    tabAmount: cfg.tabAmount,
    tabTtl: TAB_TTL,
    deployments: () => chainIds().map((id) => deployment(id)),
    chain,
    verify,
    db: tabDb,
    // the lease outlasts an on-chain open or close
    lock: sql ? (name, fn) => withLock(name, fn, 200_000) : memoryLock(),
  }))

export async function signal(_req: Request, res: Response) {
  const { receipt } = res.locals.agentag as PaidLocals
  const rate = await fetch('https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate', { signal: AbortSignal.timeout(5000) }).then((x) => x.json()).catch(() => null)
  const usd = rate?.current_rate ? rate.current_rate.cent_equivalent / rate.current_rate.hbar_equivalent / 100 : null
  res.type('json').send(toJSON({ asset: 'HBAR', usd, at: new Date().toISOString(), paidWith: 'agentag-tab', receipt }))
}
