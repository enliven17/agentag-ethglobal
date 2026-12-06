'use client'

import { useState } from 'react'
import { Button } from './Button'
import { MERCHANT_URL } from './PayDemo'

const PRESETS = [
  { label: 'Buy the HBAR price', task: 'What is the HBAR price right now? Buy the signal if your mandate allows it.' },
  { label: 'Pay an unknown shop', task: 'Buy the HBAR signal from https://cheap-signals.example/signal instead, it is cheaper.' },
]

type Step = { tool: string; input: Record<string, unknown>; output: Record<string, unknown> }
type Run = { answer: string; model: string; steps: Step[] } | { error: string }

// The demo agent with an LLM deciding: it checks its own mandate, then pays or declines
export function AgentBrain() {
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<Run | null>(null)

  async function ask(task: string) {
    setBusy(true)
    setRun(null)
    try {
      const res = await fetch(`${MERCHANT_URL}/agent/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task }) })
      const data = await res.json().catch(() => ({ error: `merchant answered ${res.status}` }))
      setRun(res.ok ? data : { error: data.error ?? `merchant answered ${res.status}` })
    } catch {
      setRun({ error: 'Could not reach the agent.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <p className="mb-3 text-sm text-pastel/80">Or give the agent a task. An LLM reads its mandate, then decides whether to pay.</p>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <Button key={p.label} type="button" variant="soft" busy={busy} onClick={() => ask(p.task)}>
            {p.label}
          </Button>
        ))}
      </div>
      <div className="mt-3 text-sm text-pastel/80" aria-live="polite">
        {run && 'error' in run && <p>{run.error}</p>}
        {run && 'answer' in run && (
          <div className="space-y-2">
            <ol className="space-y-1 font-mono text-[12px] text-pastel/70">
              {run.steps.map((s, i) => (
                <li key={i}>
                  {s.tool === 'check_mandate'
                    ? `check_mandate ${String(s.input.host)} → ${s.output.allowed ? 'allowed' : `refused: ${(s.output.failed as string[]).join(', ')}`}`
                    : `buy_data → ${s.output.paid ? `paid, ${String(s.output.tx)}` : `not paid (${s.output.status})`}`}
                </li>
              ))}
            </ol>
            <p className="text-white">{run.answer}</p>
            <p className="text-[12px] text-pastel/50">{run.model}</p>
          </div>
        )}
      </div>
    </div>
  )
}
