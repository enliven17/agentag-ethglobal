'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'

// Twenty seconds of an agent's life on a timeline: two calls, each checked, paid and recorded.
// Hover the tracks to scrub; let go and it plays again.
const LENGTH = 20
const SPEED = 2 // trace seconds per real second

type Seg = { from: number; to: number; label?: string; tone: 'navy' | 'pastel' | 'peri' | 'soft' }
const TRACKS: { name: string; segs: Seg[] }[] = [
  { name: 'Call', segs: [{ from: 0, to: 9.4, label: 'Call 01', tone: 'navy' }, { from: 9.8, to: 19.6, label: 'Call 02', tone: 'navy' }] },
  { name: 'Check', segs: [{ from: 1.2, to: 4, label: '6 / 6', tone: 'pastel' }, { from: 11, to: 13.8, label: '6 / 6', tone: 'peri' }] },
  { name: 'Pay', segs: [{ from: 4.2, to: 7.4, label: '0.001 HBAR', tone: 'soft' }, { from: 14, to: 17.2, label: '0.001 HBAR', tone: 'soft' }] },
]
const RECORD = Array.from({ length: 96 }, (_, i) => {
  const t = (i / 96) * LENGTH
  const burst = Math.exp(-((t - 7.6) ** 2) / 0.6) + Math.exp(-((t - 17.4) ** 2) / 0.6)
  return 0.18 + Math.abs(Math.sin(i * 1.7)) * 0.25 + burst * 0.7
})
const SUBTITLES: [number, string][] = [
  [0, 'Agent asks to pay.'],
  [4.2, 'Mandate allows it.'],
  [7.4, 'Receipt lands on Hedera.'],
  [9.8, 'Second call, checked again.'],
  [14, 'Owner record grows.'],
]
const LOG = [6, 11, 8, 14, 5, 9, 12, 7, 10, 4]

const fmt = (t: number) => `00:${String(Math.floor(t)).padStart(2, '0')}`

export function TracePanel({ className }: { className?: string }) {
  const [time, setTime] = useState(0)
  const scrubbing = useRef<number | null>(null)
  const track = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setTime(16)
    let raf = 0
    let last = performance.now()
    let t = 0
    let visible = true
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    if (track.current) io.observe(track.current)
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.max(0, now - last) / 1000
      last = now
      if (!visible) return
      t = scrubbing.current ?? (t + dt * SPEED) % LENGTH
      setTime(t)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [])

  const scrub = (e: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect()
    scrubbing.current = Math.min(LENGTH - 0.01, Math.max(0, ((e.clientX - r.left) / r.width) * LENGTH))
  }

  const subtitle = [...SUBTITLES].reverse().find(([at]) => time >= at)![1]
  const pct = (time / LENGTH) * 100
  const litLines = Math.floor(((time % 10) / 10) * LOG.length)

  return (
    <div className={clsx('px flex flex-col bg-plate p-6 text-white', className)}>
      <div className="px relative flex-1 overflow-hidden bg-deeper p-5" style={{ minHeight: 190 }}>
        <span className="hud absolute right-5 top-4 text-pastel/80">x402 · Hedera</span>
        <div className="mb-4 flex gap-1">
          {Array.from({ length: 28 }, (_, i) => (
            <span key={i} className={clsx('size-1.5', i === 3 ? 'bg-rec' : 'bg-periwinkle/40')} />
          ))}
        </div>
        <div className="space-y-2">
          {LOG.map((len, i) => (
            <div key={i} className="flex gap-1" style={{ paddingLeft: `${(i % 4) * 10}px` }}>
              {Array.from({ length: len }, (_, k) => (
                <span key={k} className={clsx('h-1.5 w-2.5 transition-colors duration-300', i <= litLines ? (k < 3 ? 'bg-white' : 'bg-pastel') : k < 3 ? 'bg-periwinkle/60' : 'bg-surface-3')} />
              ))}
            </div>
          ))}
        </div>
        <p key={subtitle} className="absolute bottom-4 left-1/2 -translate-x-1/2 animate-[chip_.5s_var(--ease-out-soft)] whitespace-nowrap bg-deeper/80 px-2 py-1 text-sm text-white">
          {subtitle}
        </p>
      </div>

      <div className="relative mt-7">
      <div className="grid grid-cols-[64px_1fr] gap-x-3 gap-y-2 font-mono text-[11px]">
        <span />
        <div className="relative flex justify-between text-ink-3">
          {[0, 5, 10, 15].map((s) => (
            <span key={s}>{s}s</span>
          ))}
          <span />
        </div>
        {TRACKS.map((tr) => (
          <Row key={tr.name} name={tr.name}>
            {tr.segs.map((s) => (
              <span
                key={s.from}
                className={clsx(
                  'absolute inset-y-0 flex items-center truncate px-2 text-[11px] transition-[filter] duration-300',
                  s.tone === 'navy' && 'bg-pastel text-navy',
                  s.tone === 'pastel' && 'bg-periwinkle text-white',
                  s.tone === 'peri' && 'bg-white text-navy',
                  s.tone === 'soft' && 'bg-surface-3 text-pastel',
                  time >= s.from && time <= s.to && 'brightness-110 saturate-150',
                )}
                style={{ left: `${(s.from / LENGTH) * 100}%`, width: `${((s.to - s.from) / LENGTH) * 100}%` }}
              >
                {s.label}
              </span>
            ))}
          </Row>
        ))}
        <Row name="Record">
          <div className="absolute inset-0 flex items-center gap-px">
            {RECORD.map((h, i) => (
              <span key={i} className={clsx('flex-1', (i / RECORD.length) * LENGTH <= time ? 'bg-white' : 'bg-periwinkle/45')} style={{ height: `${Math.round(h * 100)}%` }} />
            ))}
          </div>
        </Row>
      </div>
        <div
          ref={track}
          className="absolute bottom-0 left-[76px] right-0 top-5 cursor-ew-resize"
          onPointerMove={scrub}
          onPointerDown={scrub}
          onPointerLeave={() => (scrubbing.current = null)}
          role="slider"
          aria-label="Scrub the payment trace"
          aria-valuemin={0}
          aria-valuemax={LENGTH}
          aria-valuenow={Math.round(time)}
        >
          <div className="pointer-events-none absolute inset-y-0 w-px bg-rec" style={{ left: `${pct}%` }}>
            <span className="absolute -top-5 left-1/2 -translate-x-1/2 bg-rec px-1.5 py-0.5 text-[10px] text-white">{fmt(time)}</span>
          </div>
        </div>
      </div>

      <div className="hud mt-5 flex gap-4">
        <span>Trace</span>
        <span className="text-ink-3">
          {fmt(time)} / {fmt(LENGTH)}
        </span>
      </div>
    </div>
  )
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <span className="hud self-center text-ink-3">{name}</span>
      <div className="relative h-6 bg-card-2">{children}</div>
    </>
  )
}
