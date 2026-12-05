'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { renderRing } from './fx/ring'

const C = { bg: '#1b2d6b', deep: '#2a3a8a', peri: '#5b6cc4', pastel: '#aebbe0', white: '#ffffff', rec: '#ef2b2d' }
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
const ASCII = ' .:-=+*#%@'

type Fx = { name: string; kind: string; grid: number; draw: (g: Float32Array, n: number, ctx: CanvasRenderingContext2D, w: number, t: number) => void }

const FX: Fx[] = [
  {
    name: 'Halftone',
    kind: 'Stylize',
    grid: 58,
    draw(g, n, ctx, w) {
      const cell = w / n
      ctx.fillStyle = C.white
      for (let i = 0; i < g.length; i++) {
        const b = g[i]
        if (b < 0.05) continue
        ctx.beginPath()
        ctx.arc((i % n) * cell + cell / 2, Math.floor(i / n) * cell + cell / 2, Math.sqrt(b) * cell * 0.56, 0, Math.PI * 2)
        ctx.fill()
      }
    },
  },
  {
    name: 'LED grid',
    kind: 'Stylize',
    grid: 64,
    draw(g, n, ctx, w) {
      const cell = w / n
      for (let i = 0; i < g.length; i++) {
        const b = g[i]
        ctx.fillStyle = b < 0.05 ? 'rgba(174,187,224,0.10)' : `rgba(${174 + 81 * b | 0},${187 + 68 * b | 0},${224 + 31 * b | 0},${0.25 + b * 0.75})`
        ctx.beginPath()
        ctx.arc((i % n) * cell + cell / 2, Math.floor(i / n) * cell + cell / 2, cell * 0.3, 0, Math.PI * 2)
        ctx.fill()
      }
    },
  },
  {
    name: 'Pixelate',
    kind: 'Distort',
    grid: 18,
    draw(g, n, ctx, w) {
      const cell = w / n
      const tones = [C.deep, C.peri, C.pastel, C.white]
      for (let i = 0; i < g.length; i++) {
        const b = g[i]
        if (b < 0.05) continue
        ctx.fillStyle = tones[Math.min(3, Math.floor(b * 4))]
        ctx.fillRect((i % n) * cell, Math.floor(i / n) * cell, cell + 0.5, cell + 0.5)
      }
    },
  },
  {
    name: 'Dither',
    kind: 'Stylize',
    grid: 60,
    draw(g, n, ctx, w) {
      const cell = w / n
      for (let i = 0; i < g.length; i++) {
        const x = i % n
        const y = Math.floor(i / n)
        const b = g[i]
        if (b < 0.05 || b < BAYER[(y % 4) * 4 + (x % 4)]) continue
        ctx.fillStyle = b > 0.75 ? C.white : C.pastel
        ctx.fillRect(x * cell + cell * 0.1, y * cell + cell * 0.1, cell * 0.8, cell * 0.8)
      }
    },
  },
  {
    name: 'ASCII',
    kind: 'Stylize',
    grid: 40,
    draw(g, n, ctx, w) {
      const cell = w / n
      ctx.font = `${cell * 1.05}px var(--font-mono), monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (let i = 0; i < g.length; i++) {
        const b = g[i]
        if (b < 0.05) continue
        ctx.fillStyle = b > 0.7 ? C.white : C.pastel
        ctx.fillText(ASCII[Math.min(ASCII.length - 1, Math.floor(b * ASCII.length))], (i % n) * cell + cell / 2, Math.floor(i / n) * cell + cell / 2)
      }
    },
  },
  {
    name: 'Glitch',
    kind: 'Distort',
    grid: 46,
    draw(g, n, ctx, w, t) {
      const cell = w / n
      const tick = Math.floor(t * 6)
      for (let y = 0; y < n; y++) {
        // a few rows tear sideways and some flash red, reseeded six times a second
        const h = Math.sin(y * 12.9898 + tick * 78.233) * 43758.5453
        const r = h - Math.floor(h)
        const shift = r > 0.82 ? Math.round((r - 0.82) * 40 - 3) : 0
        const red = r > 0.95
        for (let x = 0; x < n; x++) {
          const b = g[y * n + x]
          if (b < 0.05) continue
          ctx.fillStyle = red ? C.rec : b > 0.7 ? C.white : C.pastel
          ctx.fillRect((x + shift) * cell + cell * 0.08, y * cell + cell * 0.08, cell * 0.84, cell * 0.84)
        }
      }
    },
  },
]

export function FxPanel({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [index, setIndex] = useState(0)
  const indexRef = useRef(0)
  const manual = useRef(0)
  indexRef.current = index

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    let visible = true
    let raf = 0
    let last = 0
    const buffers = new Map<number, Float32Array>()
    const start = performance.now()
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(el)
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible || now - last < 33) return
      last = now
      const t = (now - start) / 1000
      const w = el.clientWidth * devicePixelRatio
      if (el.width !== w) el.width = el.height = w
      const fx = FX[indexRef.current]
      const grid = renderRing(fx.grid, still ? 0.7 : t * 0.55, still ? 0.5 : 0.35 + Math.sin(t * 0.37) * 0.45, buffers.get(fx.grid))
      buffers.set(fx.grid, grid)
      ctx.fillStyle = C.bg
      ctx.fillRect(0, 0, w, w)
      fx.draw(grid, fx.grid, ctx, w, t)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [])

  // auto-advance, pausing for a while after someone picks an effect
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => {
      if (performance.now() - manual.current > 6000) setIndex((i) => (i + 1) % FX.length)
    }, 3400)
    return () => clearInterval(id)
  }, [])

  const fx = FX[index]
  return (
    <div className={clsx('px relative overflow-hidden bg-navy text-white', className)}>
      <canvas ref={canvas} className="absolute inset-0 size-full" aria-label={`Agent mark rendered with ${fx.name}`} />
      <div className="hud pointer-events-none absolute inset-x-6 top-6 flex justify-between text-white/90">
        <span className="text-pastel/70">
          {String(index + 1).padStart(2, '0')} / {String(FX.length).padStart(2, '0')}
        </span>
        <span>{fx.kind}</span>
      </div>
      <div className="absolute inset-x-6 bottom-6 flex items-end justify-between">
        <span className="hud">FX {fx.name}</span>
        <div className="flex gap-1.5">
          {FX.map((f, i) => (
            <button
              key={f.name}
              aria-label={`Show ${f.name}`}
              onClick={() => ((manual.current = performance.now()), setIndex(i))}
              className={clsx('size-2.5 transition-[background-color,transform] duration-300 hover:scale-125', i === index ? 'scale-125 bg-white' : 'bg-pastel/35')}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
