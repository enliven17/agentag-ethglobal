'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { renderRing } from './fx/ring'

// A live mandate as the owner sees it: budget burning down as the agent pays, a ticking expiry,
// the sites it may pay, and the passkey that signed it. Revoke flips the whole card.
const CAP = 50
const CELLS = 50
const SITES = ['market.example', 'data.example', 'api.weather.example']

function useHalftone(canvas: React.RefObject<HTMLCanvasElement | null>, red: boolean) {
  const redRef = useRef(red)
  redRef.current = red
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let last = 0
    let visible = true
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(el)
    const n = 46
    const buf = new Float32Array(n * n)
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible || now - last < 40) return
      last = now
      const w = el.clientWidth * devicePixelRatio
      if (el.width !== w) el.width = el.height = w
      const t = now / 1000
      const g = renderRing(n, still ? 0.8 : t * 0.45, 0.5 + Math.sin(t * 0.3) * 0.35, buf)
      ctx.clearRect(0, 0, w, w)
      ctx.fillStyle = redRef.current ? '#ef2b2d' : '#aebbe0'
      const cell = w / n
      for (let i = 0; i < g.length; i++) {
        if (g[i] < 0.05) continue
        ctx.beginPath()
        ctx.arc((i % n) * cell + cell / 2, Math.floor(i / n) * cell + cell / 2, Math.sqrt(g[i]) * cell * 0.55, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [canvas])
}

function left(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const d = Math.floor(s / 86400)
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0')
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${d}d ${hh}:${mm}:${ss}`
}

export function MandatePanel({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [spent, setSpent] = useState(12.4)
  const [expiry, setExpiry] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [revoked, setRevoked] = useState(false)
  useHalftone(canvas, revoked)

  useEffect(() => {
    setExpiry(Date.now() + 6 * 86400_000 + 4 * 3600_000)
    setNow(Date.now())
    const clock = setInterval(() => setNow(Date.now()), 1000)
    // the agent keeps paying small amounts until it nears the cap, then the demo resets
    const pay = setInterval(() => setSpent((s) => (s > CAP - 6 ? 4.2 : Math.round((s + 0.6 + Math.random() * 1.8) * 10) / 10)), 1800)
    return () => {
      clearInterval(clock)
      clearInterval(pay)
    }
  }, [])

  const used = Math.round((spent / CAP) * CELLS)
  return (
    <div className={clsx('px relative flex flex-col overflow-hidden p-7 text-white transition-colors duration-500', revoked ? 'bg-[#3a0d12]' : 'bg-navy', className)}>
      <canvas ref={canvas} className="pointer-events-none absolute -bottom-16 -right-16 size-72 opacity-40" aria-hidden />
      <div className="hud relative flex justify-between text-pastel/80">
        <span>Mandate</span>
        <span>{revoked ? 'Revoked' : 'Active'}</span>
      </div>

      <p className="relative mt-8 font-mono text-sm text-pastel">shop.ayse.eth</p>
      <p className="relative mt-1 text-5xl font-semibold tracking-[-0.04em] tabular-nums">
        {revoked ? '0' : (CAP - spent).toFixed(1)}
        <span className="ml-2 text-xl font-light text-pastel">HBAR left</span>
      </p>

      <div className="relative mt-6 grid grid-cols-[repeat(25,1fr)] gap-[3px]" aria-label={`${spent} of ${CAP} HBAR spent`}>
        {Array.from({ length: CELLS }, (_, i) => (
          <span key={i} className={clsx('aspect-square transition-colors duration-500', revoked ? 'bg-rec/40' : i < used ? 'bg-pastel' : 'bg-white/12')} />
        ))}
      </div>
      <div className="hud relative mt-2 flex justify-between text-pastel/70">
        <span>{spent.toFixed(1)} spent</span>
        <span>Cap {CAP}</span>
      </div>

      <dl className="relative mt-8 space-y-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-pastel/70">Expires in</dt>
          <dd className="font-mono tabular-nums">{revoked ? 'now' : expiry ? left(expiry - now) : ' '}</dd>
        </div>
        <div>
          <dt className="text-pastel/70">May pay</dt>
          <dd className="mt-2 flex flex-wrap gap-1">
            {SITES.map((s) => (
              <span key={s} className="px px-sm bg-white/10 px-2 py-1 font-mono text-[11px]">
                {s}
              </span>
            ))}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-pastel/70">Signed with</dt>
          <dd className="font-mono">Face ID · 0x9f2c…71ab</dd>
        </div>
      </dl>

      <div className="relative mt-auto flex gap-2 pt-8">
        <button onClick={() => setRevoked((r) => !r)} className={clsx('px px-sm flex-1 py-3 text-sm font-medium transition-colors', revoked ? 'bg-white text-navy hover:bg-edge' : 'bg-white/10 hover:bg-rec')}>
          {revoked ? 'Sign a new mandate' : 'Revoke with passkey'}
        </button>
      </div>
    </div>
  )
}
