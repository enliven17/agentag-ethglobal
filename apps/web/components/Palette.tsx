'use client'

import { useState } from 'react'
import clsx from 'clsx'

const BARS = [
  { name: 'Plate', hex: '#FFFFFF', ink: '#1b2d6b' },
  { name: 'Edge', hex: '#E7EAF0', ink: '#1b2d6b' },
  { name: 'Pastel', hex: '#AEBBE0', ink: '#1b2d6b' },
  { name: 'Periwinkle', hex: '#5B6CC4', ink: '#ffffff' },
  { name: 'Navy', hex: '#1B2D6B', ink: '#ffffff' },
  { name: 'Deep', hex: '#0E1640', ink: '#ffffff' },
  { name: 'Rec', hex: '#EF2B2D', ink: '#ffffff' },
]
// the strip under the bars: each bar's neighbour peeks through
const STRIP = ['#EF2B2D', '#0E1640', '#1B2D6B', '#0E1640', '#AEBBE0', '#0E1640', '#FFFFFF']

export function Palette({ className }: { className?: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const active = hover !== null ? BARS[hover] : null
  return (
    <div className={clsx('px flex flex-col overflow-hidden bg-deep text-white', className)} onPointerLeave={() => setHover(null)}>
      <div className="flex min-h-[260px] flex-[1.6]">
        {BARS.map((b, i) => (
          <button
            key={b.name}
            onPointerEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => {
              navigator.clipboard?.writeText(b.hex)
              setCopied(b.hex)
              setTimeout(() => setCopied(null), 1200)
            }}
            aria-label={`Copy ${b.name} ${b.hex}`}
            className="relative flex items-start justify-center pt-5 transition-[flex-grow] duration-500 ease-[var(--ease-out-soft)]"
            style={{ background: b.hex, color: b.ink, flexGrow: hover === i ? 2.6 : 1, flexBasis: 0 }}
          >
            <span className="text-lg font-semibold tracking-tight [writing-mode:vertical-rl] rotate-180">{b.name}</span>
          </button>
        ))}
      </div>
      <div className="flex h-7">
        {STRIP.map((c, i) => (
          <span key={i} className="transition-[flex-grow] duration-500 ease-[var(--ease-out-soft)]" style={{ background: c, flexGrow: hover === i ? 2.6 : 1, flexBasis: 0 }} />
        ))}
      </div>
      <div className="flex flex-1 flex-col justify-end p-6">
        <p className="text-lg font-semibold">{copied ? `Copied ${copied}` : active ? `${active.name} ${active.hex}` : 'Seven bars'}</p>
        <p className="hud mt-1 text-pastel/70">Hover · Click to copy</p>
      </div>
    </div>
  )
}
