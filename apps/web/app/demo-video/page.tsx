'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'
import { Wordmark } from '@/components/Wordmark'
import { SLIDES } from '@/components/deck/slides'

// The pitch as a deck on the site itself: arrow keys or space to move, #n in the URL picks a slide
export default function DemoVideo() {
  const root = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(0)
  const last = SLIDES.length - 1

  const go = useCallback((n: number) => setI(Math.max(0, Math.min(last, n))), [last])

  useEffect(() => {
    const fromHash = Number(window.location.hash.slice(1))
    if (fromHash >= 1 && fromHash <= SLIDES.length) setI(fromHash - 1)
  }, [])

  useEffect(() => {
    history.replaceState(null, '', `#${i + 1}`)
  }, [i])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) (e.preventDefault(), go(i + 1))
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) (e.preventDefault(), go(i - 1))
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(last)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [i, go, last])

  useGSAP(
    () => {
      if (reducedMotion()) return
      gsap.from('[data-slide] [data-in]', { y: 28, autoAlpha: 0, duration: 0.7, ease: 'expo.out', stagger: 0.05 })
    },
    { scope: root, dependencies: [i] },
  )

  return (
    <div ref={root} className="fixed inset-0 z-[60] flex flex-col bg-page text-white">
      <div className="pointer-events-none absolute inset-0 opacity-40 [background-image:radial-gradient(rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:22px_22px]" />
      <main key={i} data-slide className="relative mx-auto w-full max-w-[1280px] flex-1 overflow-y-auto px-8 py-14 sm:px-14">
        {SLIDES[i].render()}
      </main>
      <footer className="relative flex items-center justify-between gap-6 px-8 pb-6 sm:px-14">
        <Wordmark className="text-[1.1rem] opacity-70" ring={4} />
        <div className="flex items-center gap-1.5" aria-label="Slides">
          {SLIDES.map((s, n) => (
            <button key={s.id} onClick={() => go(n)} aria-label={`Slide ${n + 1}`} className={clsx('size-2.5 transition-colors duration-300', n === i ? 'bg-periwinkle' : n < i ? 'bg-white/70' : 'bg-white/15 hover:bg-white/35')} />
          ))}
        </div>
        <div className="flex items-center gap-2 font-mono text-xs text-ink-3">
          <button onClick={() => go(i - 1)} disabled={i === 0} className="px px-sm bg-deep px-3 py-2 text-white transition-opacity disabled:opacity-30">
            Back
          </button>
          <span className="w-14 text-center tabular-nums">
            {i + 1} / {SLIDES.length}
          </span>
          <button onClick={() => go(i + 1)} disabled={i === last} className="px px-sm bg-white px-3 py-2 text-navy transition-opacity disabled:opacity-30">
            Next
          </button>
        </div>
      </footer>
    </div>
  )
}
