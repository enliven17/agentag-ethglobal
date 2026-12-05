'use client'

import { useRef } from 'react'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'

// three pieces of the identity, each with a small pixel drawing that builds as it scrolls in
const FEATURES = [
  {
    hud: 'Owner',
    title: 'A passkey is the owner',
    body: 'Face ID or a fingerprint makes a P-256 key that never leaves the device. Its hash is the owner id merchants see, and the thing a ban sticks to.',
    art: 'print',
  },
  {
    hud: 'Name',
    title: 'ENS gives the agent a name',
    body: 'shop.ayse.eth lives under its owner. Text records say what it does and point at the owner id, so the name itself carries the proof.',
    art: 'tree',
  },
  {
    hud: 'Mandate',
    title: 'A mandate draws the limits',
    body: 'Signed with the passkey on Ethereum: at most 50 HBAR, only these sites, for one week. Revoke it any time, no gas needed.',
    art: 'meter',
  },
] as const

export function Statement() {
  const root = useRef<HTMLElement>(null)
  useGSAP(
    () => {
      if (reducedMotion()) return
      gsap.fromTo('[data-line="1"]', { xPercent: -16 }, { xPercent: 0, ease: 'none', scrollTrigger: { trigger: root.current, start: 'top bottom', end: 'top 25%', scrub: true } })
      gsap.fromTo('[data-line="2"]', { xPercent: 16 }, { xPercent: 0, ease: 'none', scrollTrigger: { trigger: root.current, start: 'top bottom', end: 'top 25%', scrub: true } })
      gsap.utils.toArray<HTMLElement>('[data-feature]').forEach((el) => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 85%' } })
        tl.from(el, { y: 90, autoAlpha: 0, duration: 1.1, ease: 'expo.out' }).from(el.querySelectorAll('[data-px]'), { scale: 0, transformOrigin: 'center', duration: 0.3, ease: 'back.out(3)', stagger: { amount: 0.7, from: 'random' } }, 0.2)
      })
    },
    { scope: root },
  )

  return (
    <section ref={root} className="mx-auto max-w-[1440px] overflow-hidden px-4 py-36 sm:px-6">
      <h2 className="text-[clamp(3rem,9vw,9rem)] font-semibold leading-[0.9] tracking-[-0.05em] text-white">
        <span data-line="1" className="block">
          Agents pay.
        </span>
        <span data-line="2" className="block text-right font-light text-periwinkle">
          Owners answer.
        </span>
      </h2>

      <div className="mt-24 grid gap-3 md:grid-cols-3">
        {FEATURES.map((f) => (
          <article key={f.title} data-feature className="px flex flex-col bg-plate p-7">
            <div className="hud flex justify-between text-ink-3">
              <span>{f.hud}</span>
              <span>{f.art === 'print' ? 'P-256' : f.art === 'tree' ? 'ENSv2' : 'Sepolia'}</span>
            </div>
            <div className="my-10 grid h-44 place-items-center">
              <Art kind={f.art} />
            </div>
            <h3 className="text-2xl font-semibold tracking-tight text-white">{f.title}</h3>
            <p className="mt-3 leading-relaxed text-ink-2">{f.body}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

function Art({ kind }: { kind: 'print' | 'tree' | 'meter' }) {
  const cells: { x: number; y: number; c: string }[] = []
  if (kind === 'print') {
    // concentric pixel arcs, like a fingerprint
    for (let y = 0; y < 15; y++)
      for (let x = 0; x < 15; x++) {
        const d = Math.hypot(x - 7, (y - 8) * 0.85)
        const ring = Math.round(d)
        if (d < 7.4 && ring % 2 === 0 && !(y > 9 && Math.abs(x - 7) < ring - 3)) cells.push({ x, y, c: ring > 4 ? '#aebbe0' : '#ffffff' })
      }
  } else if (kind === 'tree') {
    const parent = [[5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [5, 2], [9, 2], [5, 3], [6, 3], [7, 3], [8, 3], [9, 3]]
    parent.forEach(([x, y]) => cells.push({ x, y, c: '#ffffff' }))
    for (let y = 4; y < 8; y++) cells.push({ x: 7, y, c: '#aebbe0' })
    for (let x = 2; x <= 12; x++) cells.push({ x, y: 7, c: '#aebbe0' })
    ;[2, 7, 12].forEach((cx, i) => {
      for (let y = 8; y < 10; y++) cells.push({ x: cx, y, c: '#aebbe0' })
      for (let dy = 0; dy < 3; dy++) for (let dx = -1; dx <= 1; dx++) cells.push({ x: cx + dx, y: 10 + dy, c: i === 1 ? '#ef2b2d' : '#5b6cc4' })
    })
  } else {
    for (let x = 0; x < 15; x++)
      for (let y = 5; y < 9; y++) cells.push({ x, y, c: x < 9 ? '#ffffff' : y === 5 || y === 8 ? '#aebbe0' : '#1a2560' })
    for (let x = 0; x < 15; x += 2) cells.push({ x, y: 11, c: '#aebbe0' })
    cells.push({ x: 9, y: 3, c: '#ef2b2d' }, { x: 9, y: 4, c: '#ef2b2d' })
  }
  return (
    <svg viewBox="0 0 15 15" className="h-full" shapeRendering="crispEdges" aria-hidden>
      {cells.map((p, i) => (
        <rect key={i} data-px x={p.x + 0.08} y={p.y + 0.08} width={0.84} height={0.84} fill={p.c} />
      ))}
    </svg>
  )
}
