'use client'

import { useState } from 'react'
import { Button } from './Button'

export const MERCHANT_URL = process.env.NEXT_PUBLIC_MERCHANT_URL || 'https://agentag-merchant.vercel.app'

type Result =
  | { kind: 'paid'; tx: string; usd: number | null }
  | { kind: 'refused'; failed: string[] }
  | { kind: 'error'; message: string }

// Makes the demo agent pay the live merchant once: identity checks, x402 on Hedera, receipt on HCS
export function PayDemo() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function run() {
    setBusy(true)
    setResult(null)
    try {
      const res = await fetch(`${MERCHANT_URL}/demo/pay`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (res.status === 429) setResult({ kind: 'error', message: data.error ?? 'Too many tries, wait a moment.' })
      else if (data.payment?.success) setResult({ kind: 'paid', tx: data.payment.transaction, usd: data.body?.usd ?? null })
      else if (data.status === 403) setResult({ kind: 'refused', failed: (data.body?.verdict?.checks ?? []).filter((c: { ok: boolean }) => !c.ok).map((c: { label: string }) => c.label) })
      else setResult({ kind: 'error', message: data.error ?? `merchant answered ${data.status ?? res.status}` })
    } catch {
      setResult({ kind: 'error', message: 'Could not reach the merchant.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <Button type="button" onClick={run} busy={busy}>
        Make the demo agent pay
      </Button>
      <div className="mt-3 min-h-10 text-sm text-pastel/80" aria-live="polite">
        {!result && <p>shop.agentag.eth pays 0.001 testnet HBAR over x402 to the live merchant. The receipt lands on Hedera.</p>}
        {result?.kind === 'paid' && (
          <p>
            Paid and settled.{result.usd !== null && <> HBAR is ${result.usd.toFixed(4)}.</>}{' '}
            <a className="underline underline-offset-4" href={`https://hashscan.io/testnet/transaction/${result.tx}`} target="_blank" rel="noreferrer">
              See it on HashScan
            </a>
          </p>
        )}
        {result?.kind === 'refused' && <p>Refused before any money moved: {result.failed.join(', ') || 'a check failed'}.</p>}
        {result?.kind === 'error' && <p>{result.message}</p>}
      </div>
    </div>
  )
}
