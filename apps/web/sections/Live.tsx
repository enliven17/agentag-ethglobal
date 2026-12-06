'use client'

import { useRef } from 'react'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'
import { Lookup } from '@/components/Lookup'
import { LiveFeed } from '@/components/LiveFeed'
import { PayDemo } from '@/components/PayDemo'
import { AgentBrain } from '@/components/AgentBrain'
import { ButtonLink } from '@/components/Button'

export function Live() {
  const root = useRef<HTMLElement>(null)
  useGSAP(
    () => {
      if (reducedMotion()) return
      gsap.from('[data-live] > *', { y: 60, autoAlpha: 0, duration: 1.1, ease: 'expo.out', stagger: 0.1, scrollTrigger: { trigger: root.current, start: 'top 75%' } })
    },
    { scope: root },
  )
  return (
    <section ref={root} className="mx-auto max-w-[1440px] px-4 sm:px-6">
      <div data-live className="px grid gap-10 bg-deep p-8 text-white sm:p-12 lg:grid-cols-[1fr_1fr]">
        <div className="flex flex-col justify-between gap-10">
          <h2 className="text-[clamp(2.4rem,4.4vw,4.2rem)] font-semibold leading-[0.95] tracking-[-0.045em]">
            Every check, as it happens.
            <span className="block font-light text-pastel">Try one yourself.</span>
          </h2>
          <div className="max-w-md">
            <Lookup />
            <p className="mt-3 text-sm text-pastel/70">Any ENS subname on Sepolia. Results stream to the feed for everyone watching.</p>
            <div className="mt-8">
              <PayDemo />
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href="/create" variant="soft">
                Make your own agent
              </ButtonLink>
              <span className="text-sm text-pastel/70">A passkey, a name under agentag.eth, about a minute.</span>
            </div>
            {process.env.NEXT_PUBLIC_AGENT_BRAIN !== '0' && (
              <div className="mt-8">
                <AgentBrain />
              </div>
            )}
          </div>
        </div>
        <LiveFeed title="Checks" />
      </div>
    </section>
  )
}
