'use client'

import { useRef } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { PixelMark } from './PixelMark'
import { Tick } from './Tick'

const ROWS = ['Request signed by the agent key', 'Owner ayse.eth vouches for this agent', 'Mandate is active', 'Allowed to pay market.example', 'Within spending cap', 'Owner record is clean']

// How a merchant sees an agent at payment time; loops so the landing page feels alive.
export function HeroCard() {
  const root = useRef<HTMLDivElement>(null)
  useGSAP(
    () => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 1.6, delay: 0.6 })
      tl.set('[data-row]', { opacity: 0.25 })
        .set('[data-tick]', { scale: 0, opacity: 0 })
        .set('[data-verdict]', { opacity: 0, y: 10 })
        .to('[data-row]', { opacity: 1, duration: 0.3, stagger: 0.32 })
        .to('[data-tick]', { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(3)', stagger: 0.32 }, '<0.12')
        .to('[data-verdict]', { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out' })
      gsap.fromTo(root.current, { opacity: 0, y: 40, rotate: 2 }, { opacity: 1, y: 0, rotate: 0, duration: 1.2, ease: 'expo.out', delay: 0.2 })
    },
    { scope: root },
  )
  return (
    <div ref={root} className="rounded-[28px] bg-card p-6 shadow-pop">
      <div className="flex items-center gap-3">
        <PixelMark radius={8} className="size-11" />
        <div>
          <p className="font-mono text-sm font-medium">shop.ayse.eth</p>
          <p className="text-sm text-ink-3">wants to pay 0.001 HBAR</p>
        </div>
      </div>
      <ul className="mt-6 space-y-1">
        {ROWS.map((r) => (
          <li key={r} data-row className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm odd:bg-card-2">
            <span data-tick>
              <Tick ok />
            </span>
            {r}
          </li>
        ))}
      </ul>
      <div data-verdict className="mt-5 flex items-center justify-between rounded-2xl bg-navy px-4 py-3.5 text-white">
        <span className="text-sm">Payment accepted</span>
        <span className="font-mono text-xs text-pastel">x402 on Hedera</span>
      </div>
    </div>
  )
}
