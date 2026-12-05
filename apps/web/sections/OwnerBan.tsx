'use client'

import { useRef } from 'react'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'
import { PixelMark } from '@/components/PixelMark'

// One owner, three agents. Reports land on the owner's record; at two reporters every agent is refused,
// and a wallet spun up afterwards is refused the moment it appears.
const AGENTS = [
  { name: 'shop.mallory.eth', wallet: '0x41c2…9e07', x: 70 },
  { name: 'travel.mallory.eth', wallet: '0xb803…12fa', x: 250 },
  { name: 'research.mallory.eth', wallet: '0x6d1e…a3c4', x: 430 },
]
const REPORTS = [
  { from: 'market.example', reason: 'Charged back after delivery', seq: 118 },
  { from: 'data.example', reason: 'Scraped past its quota', seq: 131 },
]

export function OwnerBan() {
  const root = useRef<HTMLElement>(null)
  useGSAP(
    () => {
      if (reducedMotion()) return
      const tl = gsap.timeline({ scrollTrigger: { trigger: '[data-ban-board]', start: 'top 70%', end: 'bottom 35%', scrub: 0.8 } })
      tl.from('[data-link]', { strokeDashoffset: 200, duration: 1, stagger: 0.15 })
        .from('[data-agent]', { y: 30, autoAlpha: 0, duration: 0.8, stagger: 0.15 }, 0.3)
        .from('[data-report="0"]', { x: 60, autoAlpha: 0, duration: 0.8 }, 1.4)
        .from('[data-report="1"]', { x: 60, autoAlpha: 0, duration: 0.8 }, 2.2)
        .to('[data-owner-ring]', { color: '#ef2b2d', duration: 0.4 }, 2.9)
        .to('[data-link]', { stroke: '#ef2b2d', duration: 0.4 }, 2.9)
        .to('[data-agent-box]', { backgroundColor: '#ef2b2d', color: '#ffffff', duration: 0.3, stagger: 0.1 }, 3)
        .to('[data-agent-status]', { autoAlpha: 1, duration: 0.3, stagger: 0.1 }, 3)
        .from('[data-new]', { scale: 0.6, autoAlpha: 0, duration: 0.6, ease: 'back.out(2)' }, 3.8)
    },
    { scope: root },
  )

  return (
    <section ref={root} className="mx-auto grid max-w-[1440px] items-center gap-14 px-4 py-36 sm:px-6 lg:grid-cols-[1fr_1.3fr]">
      <div>
        <h2 className="text-[clamp(2.6rem,5vw,4.6rem)] font-semibold leading-[0.95] tracking-[-0.045em] text-white">
          The ban follows the owner.
          <span className="block font-light text-periwinkle">Not the wallet.</span>
        </h2>
        <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-2">
          Merchants write receipts and reports to a public Hedera topic, keyed by the owner&apos;s passkey id. Two independent reporters and every agent that owner runs is refused, everywhere. A fresh wallet points to the same owner, so it starts banned.
        </p>
      </div>

      <div data-ban-board className="px relative bg-plate p-6 sm:p-8">
        <div className="hud flex justify-between text-ink-3">
          <span>Owner record</span>
          <span>HCS topic</span>
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_200px]">
          <div className="relative">
            <div className="flex flex-col items-center">
              <span data-owner-ring className="text-white">
                <PixelMark radius={9} mono className="size-16" />
              </span>
              <p className="mt-2 font-mono text-sm">mallory.eth</p>
              <p className="font-mono text-[11px] text-ink-3">owner 0x9f2c…71ab</p>
            </div>
            <svg viewBox="0 0 500 70" className="my-2 w-full" aria-hidden>
              {AGENTS.map((a) => (
                <path key={a.name} data-link d={`M250 0 V30 H${a.x} V70`} fill="none" stroke="#aebbe0" strokeWidth={3} strokeDasharray={200} strokeDashoffset={0} />
              ))}
            </svg>
            <div className="grid grid-cols-3 gap-2">
              {AGENTS.map((a) => (
                <div key={a.name} data-agent>
                  <div data-agent-box className="px px-sm bg-card-2 p-3 text-white">
                    <p className="truncate font-mono text-[12px] font-medium">{a.name}</p>
                    <p className="font-mono text-[11px] opacity-70">{a.wallet}</p>
                  </div>
                  <p data-agent-status className="hud invisible mt-2 !text-[10px] text-rec">
                    Refused
                  </p>
                </div>
              ))}
            </div>
            <div data-new className="px px-sm mt-4 flex items-center justify-between bg-rec/10 px-4 py-3">
              <span className="font-mono text-[12px] text-rec">new wallet 0x02aa…f19c</span>
              <span className="hud !text-[10px] text-rec">Refused on arrival</span>
            </div>
          </div>
          <div className="space-y-2">
            {REPORTS.map((r, i) => (
              <div key={r.seq} data-report={i} className="px px-sm bg-deep p-4 text-white">
                <p className="hud !text-[10px] text-pastel/70">Report #{r.seq}</p>
                <p className="mt-2 text-sm">{r.reason}</p>
                <p className="mt-1 font-mono text-[11px] text-pastel">{r.from}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
