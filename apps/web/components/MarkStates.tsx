'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ringCells } from './PixelMark'

// The mark doubles as the verdict indicator. Each state is a different way of painting the same 20x20 grid.
const STATES = ['Idle', 'Checking', 'Verified', 'Refused'] as const
type State = (typeof STATES)[number]
const { n, cells } = ringCells(9, true)
const NAVY = '#1b2d6b'
const PASTEL = '#aebbe0'
const WHITE = '#ffffff'
const REC = '#ef2b2d'
const FAINT = '#e4e9f6'

function paint(state: State, cell: (typeof cells)[number], t: number) {
  switch (state) {
    case 'Idle':
      return cell.hot ? NAVY : PASTEL
    case 'Checking': {
      // a navy arc chases around the band
      const head = (t * 3.2) % (Math.PI * 2)
      const delta = (cell.angle + Math.PI - head + Math.PI * 4) % (Math.PI * 2)
      return delta < 1.6 ? (cell.hot ? NAVY : PASTEL) : FAINT
    }
    case 'Verified':
      return cell.hot ? NAVY : cell.odd ? WHITE : NAVY
    case 'Refused':
      return cell.hot ? ((Math.floor(t * 4) + cell.x) % 9 === 0 ? '#ff6b6b' : REC) : FAINT
  }
}

export function MarkStates({ className }: { className?: string }) {
  const rects = useRef<(SVGRectElement | null)[]>([])
  const [state, setState] = useState<State>('Idle')
  const stateRef = useRef<State>('Idle')
  const pinned = useRef(false)

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const start = performance.now()
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const t = (now - start) / 1000
      if (!pinned.current && !still) {
        const next = STATES[Math.floor(t / 2.4) % STATES.length]
        if (next !== stateRef.current) {
          stateRef.current = next
          setState(next)
        }
      }
      cells.forEach((c, i) => rects.current[i]?.setAttribute('fill', paint(stateRef.current, c, t)))
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const pick = (s: State) => {
    pinned.current = true
    stateRef.current = s
    setState(s)
  }

  const size = 300
  const cell = size / n
  return (
    <div className={clsx('px relative flex flex-col bg-plate p-6 text-navy', className)}>
      <div className="hud flex justify-between text-ink-3">
        <span>N {n} · Corner .24</span>
        <span className={clsx('transition-colors', state === 'Refused' ? 'text-rec' : 'text-navy')}>{state}</span>
      </div>
      <div className="relative mx-auto my-6 w-full max-w-[300px] flex-1">
        <svg viewBox={`-40 -30 ${size + 100} ${size + 60}`} className="w-full" shapeRendering="crispEdges">
          {/* construction: grid, crosshair, outline, measures */}
          {Array.from({ length: n + 1 }, (_, i) => (
            <g key={i} stroke="#e7eaf0" strokeWidth={0.6}>
              <line x1={i * cell} x2={i * cell} y1={0} y2={size} />
              <line y1={i * cell} y2={i * cell} x1={0} x2={size} />
            </g>
          ))}
          <line x1={size / 2} x2={size / 2} y1={-20} y2={size + 20} stroke="#c9d1ea" strokeWidth={0.8} />
          <line y1={size / 2} y2={size / 2} x1={-20} x2={size + 20} stroke="#c9d1ea" strokeWidth={0.8} />
          <rect x={-8} y={-8} width={size + 16} height={size + 16} rx={size * 0.2} fill="none" stroke="#c9d1ea" strokeWidth={0.8} shapeRendering="geometricPrecision" />
          {cells.map((c, i) => (
            <rect key={i} ref={(el) => void (rects.current[i] = el)} x={c.x * cell + 0.6} y={c.y * cell + 0.6} width={cell - 1.2} height={cell - 1.2} fill={c.hot ? NAVY : PASTEL} />
          ))}
          {[['1.00', 1], ['.70', 0.7], ['.48', 0.48]].map(([label, k]) => (
            <g key={label as string} className="font-mono" fill="#6e6e75" fontSize={9}>
              <line x1={size + 10} x2={size + 18} y1={size / 2 - (k as number) * 9 * cell} y2={size / 2 - (k as number) * 9 * cell} stroke="#a0a0a8" strokeWidth={0.8} />
              <text x={size + 22} y={size / 2 - (k as number) * 9 * cell + 3}>
                {label}
              </text>
            </g>
          ))}
          <g className="font-mono" fill="#6e6e75" fontSize={9}>
            <text x={-36} y={-16}>r .24</text>
            <line x1={-16} y1={-12} x2={8} y2={8} stroke="#a0a0a8" strokeWidth={0.8} />
          </g>
        </svg>
      </div>
      <div className="flex items-end justify-between">
        <span className="hud text-ink-3">Mark</span>
        <div className="flex gap-1">
          {STATES.map((s) => (
            <button key={s} onClick={() => pick(s)} className={clsx('hud px px-sm px-2 py-1 !text-[10px] transition-colors', s === state ? 'bg-navy text-white' : 'bg-edge text-ink-2 hover:bg-pastel-2')}>
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
