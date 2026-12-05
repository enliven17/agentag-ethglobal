'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { gsap } from 'gsap'
import { ringCells } from '@/lib/ring'

// The product in one loop: an agent's payment walks through the three checks a merchant runs
// (name, mandate, owner record). A clean owner gets paid and leaves a receipt; a reported owner is stopped at the record.

type Run = { agent: string; gates: [string, string, string]; bad: boolean }
const RUNS: Run[] = [
  { agent: 'shop.melis.eth', gates: ['Owner melis.eth', '37.6 of 50 HBAR', '0 reports'], bad: false },
  { agent: 'data.melis.eth', gates: ['Owner melis.eth', '4.1 of 10 HBAR', '0 reports'], bad: false },
  { agent: 'spam.mallory.eth', gates: ['Owner mallory.eth', '2.0 of 20 HBAR', '2 reports'], bad: true },
]
const GATES = [
  { name: 'Name', x: 0.41 },
  { name: 'Mandate', x: 0.55 },
  { name: 'Record', x: 0.69 },
]
const AGENT_X = 0.21
const SHOP_X = 0.88
const PATH_Y = 0.46
const COLORS = { dim: 'rgba(91,108,196,0.14)', dim2: 'rgba(91,108,196,0.3)', pastel: '#aebbe0', white: '#ffffff', rec: '#ef2b2d', peri: '#5b6cc4' }
const RING = ringCells(5)

export function HeroScreen({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [run, setRun] = useState(0)
  const [gates, setGates] = useState<number[]>([0, 0, 0]) // 0 waiting, 1 passed, 2 failed
  const [result, setResult] = useState<'' | 'paid' | 'refused'>('')

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const s = { p: 0, gates: [0, 0, 0], shop: 0, bad: 0, receipts: 3, flash: 0 }
    let visible = true
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(el)

    const span = SHOP_X - AGENT_X
    const at = (x: number) => (x - AGENT_X) / span
    const tl = gsap.timeline({ repeat: -1 })
    RUNS.forEach((r, i) => {
      const mark = (g: number, v: number) => () => {
        s.gates[g] = v
        setGates([...s.gates])
      }
      tl.call(() => {
        s.p = 0
        s.gates = [0, 0, 0]
        s.shop = 0
        s.bad = 0
        setRun(i)
        setGates([0, 0, 0])
        setResult('')
      })
      GATES.forEach((g, gi) => {
        const fail = r.bad && gi === 2
        tl.to(s, { p: at(g.x), duration: gi ? 0.7 : 1, ease: 'power2.inOut' }).call(mark(gi, fail ? 2 : 1)).to({}, { duration: 0.35 })
        if (fail)
          tl.to(s, { bad: 1, duration: 0.3 })
            .call(() => setResult('refused'))
            .to({}, { duration: 2.2 })
      })
      if (!r.bad)
        tl.to(s, { p: 1, duration: 0.8, ease: 'power2.inOut' })
          .call(() => {
            s.receipts = Math.min(s.receipts + 1, 24)
            setResult('paid')
          })
          .to(s, { shop: 1, duration: 0.3 })
          .fromTo(s, { flash: 1 }, { flash: 0, duration: 0.8 }, '<')
          .to({}, { duration: 1.6 })
    })
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) tl.pause(3.4)

    const draw = () => {
      if (!visible) return
      const W = el.clientWidth
      const H = el.clientHeight
      const dpr = devicePixelRatio
      if (el.width !== W * dpr || el.height !== H * dpr) {
        el.width = W * dpr
        el.height = H * dpr
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const cs = Math.max(8, Math.round(W / 64))
      const cols = Math.floor(W / cs)
      const rows = Math.floor(H / cs)
      const sq = (c: number, r: number, color: string, inset = 0.14) => {
        ctx.fillStyle = color
        ctx.fillRect(c * cs + cs * inset, r * cs + cs * inset, cs * (1 - inset * 2), cs * (1 - inset * 2))
      }
      const col = (x: number) => Math.round(x * cols)
      const row = Math.round(PATH_Y * rows)

      // faint dot field
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if ((c + r) % 2 === 0) sq(c, r, COLORS.dim, 0.36)

      // agent and merchant: the brand ring, merchant fills white once paid
      const ring = (cx: number, hot: string, band: string) => {
        const o = Math.floor(RING.n / 2)
        for (const cell of RING.cells) sq(cx - o + cell.x, row - o + cell.y, cell.hot ? hot : band, 0.1)
      }
      ring(col(AGENT_X), s.bad ? COLORS.rec : COLORS.white, COLORS.pastel)
      const shopLit = s.shop > 0.5
      ring(col(SHOP_X), shopLit ? COLORS.white : COLORS.dim2, shopLit ? COLORS.pastel : COLORS.dim2)
      if (s.flash > 0) {
        ctx.globalAlpha = s.flash * 0.5
        ring(col(SHOP_X), COLORS.white, COLORS.white)
        ctx.globalAlpha = 1
      }

      // the wire, lit behind the payment
      const from = col(AGENT_X) + 6
      const to = col(SHOP_X) - 6
      const head = from + (to - from) * s.p
      for (let c = from; c <= to; c++) sq(c, row, c <= head ? (s.bad ? 'rgba(239,43,45,0.55)' : COLORS.pastel) : COLORS.dim2, 0.3)

      // gates: a column of cells that lights white when passed, red when it stops the payment
      GATES.forEach((g, gi) => {
        const gc = col(g.x)
        const v = s.gates[gi]
        for (let r = -4; r <= 4; r++) {
          if (r === 0) continue
          sq(gc, row + r, v === 2 ? COLORS.rec : v === 1 ? COLORS.white : COLORS.dim2)
        }
      })

      // the payment itself, a 3x3 packet
      const pc = Math.round(head)
      const packet = s.bad ? COLORS.rec : COLORS.white
      for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) sq(pc + c, row + r, packet, 0.06)

      // HCS log along the bottom: one cell per receipt
      const ly = rows - 4
      for (let k = 0; k < 24; k++) sq(col(AGENT_X) - 5 + k * 2, ly, k < s.receipts ? COLORS.peri : COLORS.dim2)
    }
    gsap.ticker.add(draw)
    return () => {
      gsap.ticker.remove(draw)
      tl.kill()
      io.disconnect()
    }
  }, [])

  const r = RUNS[run]
  return (
    <div className={clsx('pointer-events-none relative', className)} aria-hidden>
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      <Label x={AGENT_X} y={PATH_Y + 0.14} key={`a${run}`}>
        <span className={clsx('font-mono text-[13px]', r.bad ? 'text-rec' : 'text-white')}>{r.agent}</span>
        <span className="text-[12px] text-pastel/70">Agent pays 0.001 HBAR</span>
      </Label>
      {GATES.map((g, gi) => (
        <Label key={g.name} x={g.x} y={PATH_Y - 0.2}>
          <span className={clsx('text-[13px] font-medium transition-colors duration-300', gates[gi] === 2 ? 'text-rec' : gates[gi] === 1 ? 'text-white' : 'text-pastel/60')}>{g.name}</span>
          <span className={clsx('font-mono text-[11px] transition-opacity duration-300', gates[gi] ? 'opacity-100' : 'opacity-0', gates[gi] === 2 ? 'text-rec' : 'text-pastel')}>{r.gates[gi]}</span>
        </Label>
      ))}
      <Label x={SHOP_X} y={PATH_Y + 0.14}>
        <span className="font-mono text-[13px] text-white">market.example</span>
        <span className="text-[12px] text-pastel/70">Merchant</span>
      </Label>
      {result && (
        <div key={`${run}${result}`} className="absolute left-1/2 top-[70%] -translate-x-1/2 animate-[chip_.5s_var(--ease-out-soft)]">
          <span className={clsx('px px-sm whitespace-nowrap px-3 py-1.5 text-sm font-medium', result === 'paid' ? 'bg-white text-navy' : 'bg-rec text-white')}>
            {result === 'paid' ? 'Paid. Receipt written to Hedera' : 'Refused. The owner was reported twice'}
          </span>
        </div>
      )}
    </div>
  )
}

function Label({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  return (
    <div className="absolute flex -translate-x-1/2 flex-col items-center gap-0.5 whitespace-nowrap animate-[chip_.5s_var(--ease-out-soft)]" style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>
      {children}
    </div>
  )
}
