'use client'

import { useRef, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(ScrollTrigger)

// Fades and lifts every [data-reveal] inside as it scrolls into view, staggered in batches.
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const root = useRef<HTMLDivElement>(null)
  useGSAP(
    () => {
      ScrollTrigger.batch(gsap.utils.toArray<HTMLElement>('[data-reveal]', root.current), {
        start: 'top 92%',
        once: true,
        onEnter: (els) =>
          gsap.fromTo(els, { opacity: 0, y: 28, filter: 'blur(6px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.9, ease: 'expo.out', stagger: 0.08, delay }),
      })
    },
    { scope: root },
  )
  return (
    <div ref={root} className={className}>
      {children}
    </div>
  )
}
