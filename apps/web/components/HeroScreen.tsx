'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { gsap } from 'gsap'

// A pixel screen behind the hero copy: an agent's payment request gets framed, checked and settled.
// Geometry is in grid cells so it stays crisp at any size; chips are DOM so the text stays sharp.

type Chip = { text: string; tone: 'edge' | 'pastel' | 'rec' }
type Scene = { label: string; box: [number, number, number, number]; cursor: [number, number]; chips: Chip[]; mark: 'wait' | 'ok' | 'bad' }

const SCENES: Scene[] = [
  { label: 'x402 request', box: [0.5, 0.3, 0.3, 0.4], cursor: [0.46, 0.62], chips: [{ text: '402 · 0.001 HBAR', tone: 'rec' }, { text: 'shop.ayse.eth', tone: 'edge' }], mark: 'wait' },
  { label: 'Identity', box: [0.3, 0.18, 0.34, 0.36], cursor: [0.62, 0.5], chips: [{ text: 'shop.ayse.eth', tone: 'edge' }, { text: 'Owner ayse.eth', tone: 'pastel' }], mark: 'wait' },
  { label: 'Mandate', box: [0.56, 0.22, 0.28, 0.5], cursor: [0.54, 0.7], chips: [{ text: 'Cap 50 HBAR', tone: 'edge' }, { text: '6 days left', tone: 'pastel' }], mark: 'ok' },
  { label: 'Settled', box: [0.4, 0.34, 0.36, 0.38], cursor: [0.74, 0.68], chips: [{ text: 'HCS 0.0.51203', tone: 'edge' }, { text: 'Paid', tone: 'pastel' }], mark: 'ok' },
  { label: 'Refused', box: [0.48, 0.26, 0.3, 0.42], cursor: [0.5, 0.66], chips: [{ text: 'spam.mallory.eth', tone: 'edge' }, { text: 'Owner banned', tone: 'rec' }], mark: 'bad' },
]

const COLORS = { dim: 'rgba(91,108,196,0.16)', dim2: 'rgba(91,108,196,0.28)', navy: '#1b2d6b', peri: '#5b6cc4', pastel: '#aebbe0', white: '#ffffff', rec: '#ef2b2d', deep: '#0a1033' }

export function HeroScreen({ className }: { className?: string }) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState(0)

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const s = { x: 0.5, y: 0.3, w: 0.3, h: 0.4, cx: 0.4, cy: 0.6, scan: 0, mark: 0 as number }
    const markOf = { wait: 0, ok: 1, bad: 2 }
    let current = 0
    let visible = true
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(el)

    const tl = gsap.timeline({ repeat: -1 })
    SCENES.forEach((sc, i) => {
      tl.call(() => {
        current = i
        s.mark = markOf[sc.mark]
        setScene(i)
      })
        .to(s, { x: sc.box[0], y: sc.box[1], w: sc.box[2], h: sc.box[3], duration: 1, ease: 'expo.inOut' })
        .to(s, { cx: sc.cursor[0], cy: sc.cursor[1], duration: 1.1, ease: 'power3.inOut' }, '<0.1')
        .fromTo(s, { scan: 0 }, { scan: 1, duration: 1.6, ease: 'none' }, '<0.4')
        .to({}, { duration: 0.8 })
    })
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) tl.pause(2.5)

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
      const cs = Math.max(8, Math.round(W / 62))
      const cols = Math.floor(W / cs)
      const rows = Math.floor(H / cs)
      const sq = (c: number, r: number, color: string, inset = 0.14) => {
        ctx.fillStyle = color
        ctx.fillRect(c * cs + cs * inset, r * cs + cs * inset, cs * (1 - inset * 2), cs * (1 - inset * 2))
      }

      // faint app window in the background
      const bx = Math.round(cols * 0.12)
      const by = Math.round(rows * 0.08)
      const bw = Math.round(cols * 0.78)
      const bh = Math.round(rows * 0.74)
      for (let c = bx; c < bx + bw; c++) sq(c, by, c === bx + 2 ? 'rgba(239,43,45,0.55)' : COLORS.dim2)
      for (let r = by + 2; r < by + bh; r++) for (let c = bx; c < bx + bw; c++) if ((c + r) % 2 === 0) sq(c, r, COLORS.dim, 0.2)
      const ax = bx + Math.round(bw * 0.2)
      const ay = by + Math.round(bh * 0.3)
      const ar = Math.round(Math.min(bw, bh) * 0.12)
      for (let r = -ar; r <= ar; r++) for (let c = -ar; c <= ar; c++) if (c * c + r * r <= ar * ar) sq(ax + c, ay + r, COLORS.dim2, 0.1)
      for (let line = 0; line < 6; line++) {
        const len = [10, 14, 8, 12, 6, 11][line]
        for (let c = 0; c < len; c++) sq(bx + Math.round(bw * 0.42) + c, by + 4 + line * 2, COLORS.dim2)
      }

      // the framed agent window
      const fx = Math.round(s.x * cols)
      const fy = Math.round(s.y * rows)
      const fw = Math.max(8, Math.round(s.w * cols))
      const fh = Math.max(8, Math.round(s.h * rows))
      ctx.fillStyle = COLORS.deep
      ctx.fillRect(fx * cs, fy * cs, fw * cs, fh * cs)
      const accent = s.mark === 2 ? COLORS.rec : COLORS.white
      for (let c = fx; c < fx + fw; c++) {
        sq(c, fy, c % 2 ? accent : COLORS.pastel)
        sq(c, fy + fh - 1, c % 2 ? accent : COLORS.pastel)
      }
      for (let r = fy; r < fy + fh; r++) {
        sq(fx, r, r % 2 ? accent : COLORS.pastel)
        sq(fx + fw - 1, r, r % 2 ? accent : COLORS.pastel)
      }
      for (let c = fx + 1; c < fx + fw - 1; c++) sq(c, fy + 1, c === fx + 2 ? COLORS.rec : COLORS.navy)
      const lines = Math.floor((fh - 6) / 2)
      for (let l = 0; l < lines; l++) {
        const indent = [1, 2, 2, 3, 3, 2, 1, 2][l % 8]
        const len = Math.max(2, Math.min(fw - indent - 4, [5, 9, 6, 11, 4, 8, 7, 10][(l + current) % 8]))
        // the scan lights each line in turn, like the checks being read
        const lit = l / lines < s.scan
        for (let c = 0; c < len; c++) sq(fx + 1 + indent + c, fy + 3 + l * 2, c < 2 ? (lit ? COLORS.white : COLORS.peri) : lit ? COLORS.pastel : COLORS.navy)
      }
      // verdict glyph in the corner of the frame
      const gx = fx + fw - 5
      const gy = fy + fh - 5
      const glyph = s.mark === 1 ? [[0, 1], [1, 2], [2, 0], [2, 1]] : s.mark === 2 ? [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]] : [[1, 1]]
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) sq(gx + c, gy + r, s.mark === 2 ? 'rgba(239,43,45,0.25)' : 'rgba(174,187,224,0.18)')
      for (const [c, r] of glyph) sq(gx + c, gy + r, s.mark === 2 ? COLORS.rec : COLORS.white)

      // dock of tiny 3x3 tiles, the last one recording
      const dx = Math.round(cols * 0.5) - 14
      const dy = rows - 4
      for (let k = 0; k < 7; k++)
        for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) sq(dx + k * 4 + c, dy + r, k === 6 ? 'rgba(239,43,45,0.6)' : k === current ? COLORS.pastel : COLORS.dim2)

      // pixel cursor
      const px = Math.round(s.cx * cols)
      const py = Math.round(s.cy * rows)
      const arrow = ['1', '11', '121', '1221', '12221', '122221', '1221', '11 1', '1  1']
      arrow.forEach((row, r) => [...row].forEach((v, c) => v !== ' ' && sq(px + c, py + r, v === '1' ? COLORS.deep : COLORS.white, 0.02)))

      // chips ride the top edge of the frame
      if (chips.current) chips.current.style.transform = `translate(${fx * cs}px, ${fy * cs - 34}px)`
    }
    gsap.ticker.add(draw)
    return () => {
      gsap.ticker.remove(draw)
      tl.kill()
      io.disconnect()
    }
  }, [])

  const sc = SCENES[scene]
  return (
    <div ref={wrap} className={clsx('pointer-events-none relative', className)} aria-hidden>
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      <div ref={chips} className="absolute left-0 top-0 flex gap-1.5 will-change-transform">
        {sc.chips.map((c) => (
          <span
            key={c.text}
            className={clsx(
              'px px-sm whitespace-nowrap px-2.5 py-1 font-mono text-[12px] animate-[chip_.5s_var(--ease-out-soft)]',
              c.tone === 'edge' && 'bg-edge text-navy',
              c.tone === 'pastel' && 'bg-pastel text-navy',
              c.tone === 'rec' && 'bg-rec text-white',
            )}
          >
            {c.text}
          </span>
        ))}
      </div>
    </div>
  )
}
