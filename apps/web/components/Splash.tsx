'use client'

import { useRef, useState } from 'react'
import { gsap, markSplashDone, reducedMotion, useGSAP } from '@/lib/motion'
import { PixelMark } from './PixelMark'

const seen = () => {
  try {
    return sessionStorage.getItem('splash') === '1'
  } catch {
    return false
  }
}

// The ring assembles cell by cell from the outside in, the name rises, then the screen splits open.
export function Splash() {
  const root = useRef<HTMLDivElement>(null)
  const [gone, setGone] = useState(false)

  useGSAP(
    (_, contextSafe) => {
      if (seen() || reducedMotion()) {
        setGone(true)
        return markSplashDone()
      }
      document.documentElement.style.overflow = 'hidden'
      const finish = contextSafe!(() => {
        try {
          sessionStorage.setItem('splash', '1')
        } catch {}
        document.documentElement.style.overflow = ''
        setGone(true)
      })
      const cells = gsap.utils.toArray<SVGRectElement>('[data-cell]', root.current)
      cells.sort((a, b) => Number(b.dataset.d) - Number(a.dataset.d))
      gsap
        .timeline({ defaults: { ease: 'expo.out' }, onComplete: finish })
        .from(cells, { scale: 0, transformOrigin: 'center', duration: 0.4, ease: 'back.out(3)', stagger: { amount: 0.8 } })
        .from('[data-char]', { yPercent: 110, duration: 0.9, stagger: 0.035 }, 0.55)
        .from('[data-sub]', { autoAlpha: 0, y: 10, duration: 0.6 }, 0.9)
        .to('[data-content]', { autoAlpha: 0, scale: 0.96, duration: 0.4, ease: 'power2.in' }, '+=0.25')
        .add(markSplashDone, '-=0.1')
        .to('[data-top]', { yPercent: -100, duration: 1, ease: 'expo.inOut' }, '<')
        .to('[data-bottom]', { yPercent: 100, duration: 1, ease: 'expo.inOut' }, '<')
      return () => {
        document.documentElement.style.overflow = ''
      }
    },
    { scope: root },
  )

  if (gone) return null
  return (
    <div ref={root} className="splash fixed inset-0 z-[100]" aria-hidden>
      <div data-top className="absolute inset-x-0 top-0 h-1/2 bg-deep" />
      <div data-bottom className="absolute inset-x-0 bottom-0 h-1/2 bg-deep" />
      <div data-content className="relative grid h-full place-items-center">
        <div className="flex flex-col items-center gap-7">
          <PixelMark radius={16} className="size-32" light />
          <div className="overflow-hidden text-4xl font-semibold tracking-[-0.04em] text-white">
            {'ethglobal'.split('').map((c, i) => (
              <span key={i} data-char className="inline-block">
                {c}
              </span>
            ))}
          </div>
          <p data-sub className="hud text-pastel/80">
            Identity before payment
          </p>
        </div>
      </div>
    </div>
  )
}
