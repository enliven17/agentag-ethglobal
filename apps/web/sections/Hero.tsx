'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { gsap, reducedMotion, splashDone, SplitText, useGSAP } from '@/lib/motion'
import { HeroScreen } from '@/components/HeroScreen'
import { Magnetic } from '@/components/Magnetic'

const COMMAND = 'pnpm agent shop.ayse.eth'

const STATS = [
  { k: 'Name, owner and record checked', v: 'shop.ayse.eth verified', tone: 'bg-white text-navy', Icon: () => <PixelGlyph cells={[[0, 2], [1, 3], [2, 2], [3, 1], [4, 0]]} /> },
  { k: 'Left on a one week mandate', v: '37.6 of 50 HBAR', tone: 'bg-periwinkle text-white', Icon: () => <PixelGlyph cells={[[0, 4], [1, 4], [1, 3], [2, 4], [2, 3], [2, 2], [3, 4], [3, 3], [3, 2], [3, 1]]} /> },
  { k: 'Two reports ban the owner', v: 'mallory.eth refused', tone: 'bg-rec text-white', Icon: () => <PixelGlyph cells={[[0, 0], [4, 0], [1, 1], [3, 1], [2, 2], [1, 3], [3, 3], [0, 4], [4, 4]]} /> },
]

export function Hero() {
  const root = useRef<HTMLElement>(null)
  const [copied, setCopied] = useState(false)

  useGSAP(
    (_, contextSafe) => {
      if (reducedMotion()) return
      let split: SplitText | undefined
      let cancelled = false
      gsap.set(['[data-hero-panel]', '[data-bento]'], { autoAlpha: 0 })
      const intro = contextSafe!(() => {
        if (cancelled) return
        split = SplitText.create('[data-hero-title]', { type: 'lines,words', mask: 'lines' })
        gsap
          .timeline({ defaults: { ease: 'expo.out' } })
          .set('[data-hero-panel]', { autoAlpha: 1 })
          .fromTo('[data-hero-panel]', { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, clearProps: 'clipPath' }, 0)
          .from(split.words, { yPercent: 115, duration: 1.1, stagger: 0.05 }, 0.2)
          .from('[data-hero-actions] > *', { y: 24, autoAlpha: 0, duration: 0.9, stagger: 0.08 }, 0.6)
          .from('[data-hero-screen]', { autoAlpha: 0, duration: 1.2 }, 0.5)
          .fromTo('[data-bento]', { y: 80, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1.2, stagger: 0.09 }, 0.35)
      })
      Promise.all([document.fonts.ready, splashDone]).then(intro)

      // the hero panel settles into the page as you scroll past it
      gsap
        .timeline({ scrollTrigger: { trigger: '[data-hero-panel]', start: 'top top+=80', end: 'bottom top', scrub: true } })
        .to('[data-hero-panel]', { scale: 0.94, ease: 'none' }, 0)
        .to('[data-hero-title]', { yPercent: -30, ease: 'none' }, 0)
      return () => {
        cancelled = true
        split?.revert()
      }
    },
    { scope: root },
  )

  return (
    <section ref={root} className="px-3 pt-20 sm:px-4">
      <div data-hero-panel className="px relative min-h-[78vh] overflow-hidden bg-deep p-8 text-white will-change-transform sm:p-12">
        <div data-hero-screen className="absolute inset-y-0 right-0 hidden w-[56%] md:block">
          <HeroScreen className="size-full" />
        </div>
        <div className="hud absolute right-8 top-8 text-pastel/70">Sepolia · Hedera</div>
        <div className="relative flex h-full min-h-[calc(78vh-6rem)] flex-col justify-end">
          <h1 data-hero-title className="max-w-[640px] text-[clamp(3rem,5.4vw,6rem)] font-semibold leading-[0.92] tracking-[-0.05em]">
            Know whose agent pays you.
            <span className="block font-light text-pastel">Before the money moves.</span>
          </h1>
          <div data-hero-actions className="mt-10 flex flex-wrap gap-2">
            <Magnetic>
              <Link href="/agent" className="px group flex h-14 items-center gap-3 bg-white px-6 font-medium text-navy transition-colors hover:bg-edge">
                <PixelArrow />
                Check an agent
              </Link>
            </Magnetic>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(COMMAND)
                setCopied(true)
                setTimeout(() => setCopied(false), 1400)
              }}
              className="px flex h-14 items-center gap-3 bg-white/8 px-6 font-mono text-sm text-white transition-colors hover:bg-white/14"
            >
              <span className="text-pastel">$</span>
              {copied ? 'copied' : COMMAND}
            </button>
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {STATS.map((st) => (
          <div key={st.k} data-bento className="px flex items-center gap-4 bg-deep px-5 py-4 text-white">
            <span className={clsx('px px-sm grid size-10 shrink-0 place-items-center', st.tone)}>
              <st.Icon />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-medium">{st.v}</p>
              <p className="truncate text-sm text-pastel/60">{st.k}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function PixelArrow() {
  return (
    <svg viewBox="0 0 5 5" className="size-4 transition-transform duration-300 group-hover:translate-x-1" shapeRendering="crispEdges" aria-hidden>
      {[[2, 0], [3, 1], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [3, 3], [2, 4]].map(([x, y]) => (
        <rect key={`${x}${y}`} x={x} y={y} width={0.9} height={0.9} fill="currentColor" />
      ))}
    </svg>
  )
}

function PixelGlyph({ cells }: { cells: number[][] }) {
  return (
    <svg viewBox="0 0 5 5" className="size-4" shapeRendering="crispEdges" aria-hidden>
      {cells.map(([x, y]) => (
        <rect key={`${x}${y}`} x={x} y={y} width={0.9} height={0.9} fill="currentColor" />
      ))}
    </svg>
  )
}
