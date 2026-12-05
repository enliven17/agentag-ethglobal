'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ringCells } from './PixelMark'

// The verdict as a merchant's dashboard shows it. The mark is the status light: a chase while
// checking, solid and checkered when verified, red when refused.
const STATES = ['Checking', 'Verified', 'Checking', 'Refused'] as const
type State = (typeof STATES)[number]
const AGENTS: Record<State, { name: string; owner: string; checks: number }> = {
  Checking: { name: 'research.ayse.eth', owner: 'ayse.eth', checks: 3 },
  Verified: { name: 'shop.ayse.eth', owner: 'ayse.eth', checks: 7 },
  Refused: { name: 'spam.mallory.eth', owner: 'mallory.eth', checks: 6 },
}
const { n, cells } = ringCells(9, true)
const COLORS = { hot: '#ffffff', band: '#aebbe0', peri: '#5b6cc4', rec: '#ef2b2d', faint: '#1a2560' }

function paint(state: State, c: (typeof cells)[number], t: number) {
  if (state === 'Checking') {
    const head = (t * 3.2) % (Math.PI * 2)
    const delta = (c.angle + Math.PI - head + Math.PI * 4) % (Math.PI * 2)
    return delta < 1.7 ? (c.hot ? COLORS.hot : COLORS.band) : COLORS.faint
  }
  if (state === 'Verified') return c.hot ? COLORS.hot : c.odd ? COLORS.peri : COLORS.band
  return c.hot ? COLORS.rec : COLORS.faint
}

export function AgentStatus({ className }: { className?: string }) {
  const rects = useRef<(SVGRectElement | null)[]>([])
  const [state, setState] = useState<State>('Checking')
  const stateRef = useRef<State>('Checking')

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const start = performance.now()
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const t = Math.max(0, now - start) / 1000
      const next = still ? 'Verified' : STATES[Math.floor(t / 2.6) % STATES.length]
      if (next !== stateRef.current) {
        stateRef.current = next
        setState(next)
      }
      cells.forEach((c, i) => rects.current[i]?.setAttribute('fill', paint(stateRef.current, c, t)))
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const a = AGENTS[state] ?? AGENTS.Checking
  const bad = state === 'Refused'
  return (
    <div className={clsx('px flex flex-col bg-plate p-6 text-white', className)}>
      <div className="hud flex justify-between text-ink-3">
        <span>Agent</span>
        <span className={clsx('transition-colors', bad ? 'text-rec' : state === 'Verified' ? 'text-white' : 'text-periwinkle')}>{state}</span>
      </div>
      <div className="my-6 flex items-center gap-5">
        <svg viewBox={`0 0 ${n} ${n}`} className="size-28 shrink-0" shapeRendering="crispEdges" aria-label={`Status ${state}`}>
          {cells.map((c, i) => (
            <rect key={i} ref={(el) => void (rects.current[i] = el)} x={c.x + 0.06} y={c.y + 0.06} width={0.88} height={0.88} fill={c.hot ? COLORS.hot : COLORS.band} />
          ))}
        </svg>
        <div className="min-w-0">
          <p key={a.name} className="animate-[chip_.5s_var(--ease-out-soft)] truncate font-mono text-[15px] font-medium">
            {a.name}
          </p>
          <p className="mt-1 text-sm text-ink-3">owned by {a.owner}</p>
          <p className={clsx('mt-4 text-4xl font-semibold tracking-[-0.04em] tabular-nums', bad && 'text-rec')}>
            {a.checks}
            <span className="text-lg font-light text-ink-3"> / 7 checks</span>
          </p>
        </div>
      </div>
      <dl className="mt-auto divide-y divide-line border-y border-line text-sm">
        {[
          ['agent-context', bad ? 'Bulk data collector' : 'Buys market data for Ayse'],
          ['agent-endpoint[web]', bad ? 'spam.example/a2a' : 'shop.ayse.dev/agent'],
          ['agent-registration', 'ERC-8004 #167'],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-2.5">
            <dt className="font-mono text-[12px] text-ink-3">{k}</dt>
            <dd className="truncate">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
