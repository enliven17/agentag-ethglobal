'use client'

import { useRef } from 'react'
import { gsap, reducedMotion, ScrollTrigger, useGSAP } from '@/lib/motion'

// Endless strip that speeds up and flips direction with the scroll
export function Marquee({ items }: { items: string[] }) {
  const root = useRef<HTMLDivElement>(null)
  useGSAP(
    () => {
      if (reducedMotion()) return
      const track = root.current!.querySelector('[data-track]')!
      const loop = gsap.to(track, { xPercent: -50, duration: 28, ease: 'none', repeat: -1 })
      ScrollTrigger.create({
        trigger: root.current,
        start: 'top bottom',
        end: 'bottom top',
        onUpdate: (self) => {
          gsap.to(loop, { timeScale: self.direction * Math.min(4, 1 + Math.abs(self.getVelocity()) / 400), duration: 0.3, overwrite: true })
          gsap.to(loop, { timeScale: self.direction, duration: 1.2, delay: 0.3, overwrite: false })
        },
      })
    },
    { scope: root },
  )
  const row = [...items, ...items]
  return (
    <div ref={root} className="overflow-hidden py-7" aria-label={items.join(', ')}>
      <div data-track className="flex w-max items-center gap-10 whitespace-nowrap">
        {row.map((t, i) => (
          <span key={i} className="flex items-center gap-10 text-[clamp(1.6rem,3.4vw,3rem)] font-semibold tracking-[-0.03em] text-white">
            {t}
            <span className="grid grid-cols-2 gap-[3px]" aria-hidden>
              {[0, 1, 2, 3].map((k) => (
                <span key={k} className={k === (i % 4) ? 'size-2 bg-rec' : 'size-2 bg-pastel'} />
              ))}
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}
