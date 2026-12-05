'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { gsap, reducedMotion, splashDone, SplitText, useGSAP } from '@/lib/motion'
import { HeroScreen } from '@/components/HeroScreen'
import { FxPanel } from '@/components/FxPanel'
import { MarkStates } from '@/components/MarkStates'
import { TracePanel } from '@/components/TracePanel'
import { Palette } from '@/components/Palette'
import { Magnetic } from '@/components/Magnetic'

const COMMAND = 'pnpm agent shop.ayse.eth'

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
          .set(['[data-hero-panel]', '[data-bento]'], { autoAlpha: 1 })
          .fromTo('[data-hero-panel]', { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, clearProps: 'clipPath' }, 0)
          .from(split.words, { yPercent: 115, duration: 1.1, stagger: 0.05 }, 0.2)
          .from('[data-hero-actions] > *', { y: 24, autoAlpha: 0, duration: 0.9, stagger: 0.08 }, 0.6)
          .from('[data-hero-screen]', { autoAlpha: 0, duration: 1.2 }, 0.5)
          .from('[data-bento]', { y: 80, autoAlpha: 0, duration: 1.2, stagger: 0.09 }, 0.35)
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
    <section ref={root} className="mx-auto max-w-[1440px] px-4 pt-24 sm:px-6">
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
        <div data-hero-panel className="px relative min-h-[620px] overflow-hidden bg-deep p-8 text-white will-change-transform sm:p-10">
          <div data-hero-screen className="absolute inset-y-0 right-0 hidden w-[62%] md:block">
            <HeroScreen className="size-full" />
          </div>
          <div className="hud absolute right-8 top-8 text-pastel/70">Sepolia · Hedera</div>
          <div className="relative flex h-full flex-col justify-end">
            <h1 data-hero-title className="max-w-[640px] text-[clamp(2.8rem,5.6vw,5.4rem)] font-semibold leading-[0.95] tracking-[-0.045em]">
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
        <div data-bento>
          <FxPanel className="aspect-square h-full w-full lg:aspect-auto" />
        </div>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-[1fr_1.3fr_1fr]">
        <div data-bento>
          <MarkStates className="h-full" />
        </div>
        <div data-bento>
          <TracePanel className="h-full" />
        </div>
        <div data-bento className="md:col-span-2 lg:col-span-1">
          <Palette className="h-full min-h-[420px]" />
        </div>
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
