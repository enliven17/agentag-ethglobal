'use client'

import { useRef } from 'react'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'
import { MandatePanel } from '@/components/MandatePanel'
import { AgentStatus } from '@/components/AgentStatus'
import { OwnerRecord } from '@/components/OwnerRecord'
import { TracePanel } from '@/components/TracePanel'

// The live product panels, moved out of the hero so it can breathe.
export function Product() {
  const root = useRef<HTMLElement>(null)
  useGSAP(
    () => {
      if (reducedMotion()) return
      gsap.fromTo('[data-card]', { y: 80, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1.1, ease: 'expo.out', stagger: 0.1, scrollTrigger: { trigger: root.current, start: 'top 75%' } })
    },
    { scope: root },
  )

  return (
    <section ref={root} className="mx-auto max-w-[1440px] px-4 pb-36 sm:px-6">
      <h2 className="mb-14 max-w-3xl text-[clamp(2.4rem,4.6vw,4.4rem)] font-semibold leading-[0.95] tracking-[-0.045em] text-white">
        One agent, seen from every side.
        <span className="block font-light text-periwinkle">Live, while it pays.</span>
      </h2>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <div data-card>
          <MandatePanel className="h-full" />
        </div>
        <div data-card>
          <AgentStatus className="h-full" />
        </div>
        <div data-card className="md:col-span-2 lg:col-span-1">
          <OwnerRecord className="h-full" />
        </div>
        <div data-card className="md:col-span-2 lg:col-span-3">
          <TracePanel />
        </div>
      </div>
    </section>
  )
}
