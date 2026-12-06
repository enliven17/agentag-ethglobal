'use client'

import { useRef } from 'react'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'
import { PixelMark } from '@/components/PixelMark'
import { ButtonLink } from '@/components/Button'

// One owner, three agents. Reports land on the owner's record; at two reporters every agent is refused,
// and a wallet spun up afterwards is refused the moment it appears.
const AGENTS = [
  { name: 'shop.mallory.eth', wallet: '0x41c2…9e07' },
  { name: 'travel.mallory.eth', wallet: '0xb803…12fa' },
  { name: 'research.mallory.eth', wallet: '0x6d1e…a3c4' },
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
      const tl = gsap.timeline({ scrollTrigger: { trigger: '[data-ban-board]', start: 'top 70%', end: 'bottom 40%', scrub: 0.8 } })
      tl.from('[data-agent]', { y: 24, autoAlpha: 0, duration: 0.8, stagger: 0.15 })
        .from('[data-report="0"]', { y: 30, autoAlpha: 0, duration: 0.8 }, 1)
        .to('[data-slot="0"]', { backgroundColor: '#ef2b2d', borderColor: '#ef2b2d', duration: 0.3 }, 1.5)
        .from('[data-report="1"]', { y: 30, autoAlpha: 0, duration: 0.8 }, 2)
        .to('[data-slot="1"]', { backgroundColor: '#ef2b2d', borderColor: '#ef2b2d', duration: 0.3 }, 2.5)
        .to('[data-owner-ring]', { color: '#ef2b2d', duration: 0.4 }, 2.8)
        .to('[data-standing="ok"]', { autoAlpha: 0, duration: 0.2 }, 2.8)
        .from('[data-standing="ban"]', { autoAlpha: 0, duration: 0.2 }, 2.9)
        .to('[data-agent]', { backgroundColor: 'rgba(239,43,45,0.1)', duration: 0.3, stagger: 0.12 }, 3)
        .to('[data-ok]', { autoAlpha: 0, duration: 0.2, stagger: 0.12 }, 3)
        .from('[data-no]', { autoAlpha: 0, duration: 0.2, stagger: 0.12 }, 3.05)
        .from('[data-new]', { y: 24, autoAlpha: 0, duration: 0.6, ease: 'back.out(2)' }, 3.8)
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
        <ButtonLink href="/lab" className="mt-8">
          Run it live
        </ButtonLink>
      </div>

      <div data-ban-board className="px overflow-hidden bg-plate text-white">
        <div className="flex items-center gap-5 p-6 sm:p-8">
          <span data-owner-ring className="text-white">
            <PixelMark radius={9} mono className="size-14" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-lg font-medium">mallory.eth</p>
            <p className="font-mono text-xs text-ink-3">owner 0x9f2c…71ab</p>
          </div>
          <div className="text-right">
            <p className="relative text-sm font-medium">
              <span data-standing="ok" className="text-pastel">Good standing</span>
              <span data-standing="ban" className="absolute right-0 top-0 whitespace-nowrap text-rec">Owner banned</span>
            </p>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <span className="mr-1 text-xs text-ink-3">Reports</span>
              {[0, 1].map((i) => (
                <span key={i} data-slot={i} className="size-4 border border-pastel/40" />
              ))}
            </div>
          </div>
        </div>

        <div className="grid border-y border-white/8 sm:grid-cols-2 sm:divide-x sm:divide-white/8">
          {REPORTS.map((r, i) => (
            <div key={r.seq} data-report={i} className="bg-deep p-5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-mono text-pastel">{r.from}</span>
                <span className="bg-rec px-1.5 py-0.5 font-mono text-[10px] text-white">#{r.seq}</span>
              </div>
              <p className="mt-3 text-[15px]">{r.reason}</p>
            </div>
          ))}
        </div>

        <ul className="space-y-1 p-3">
          {AGENTS.map((a) => (
            <li key={a.name} data-agent className="grid grid-cols-[1fr_auto_6rem] items-center gap-4 px-4 py-3">
              <span className="truncate font-mono text-sm">{a.name}</span>
              <span className="hidden font-mono text-xs text-ink-3 sm:block">{a.wallet}</span>
              <span className="relative text-right text-sm font-medium">
                <span data-ok className="text-pastel">Allowed</span>
                <span data-no className="absolute right-0 top-0 text-rec">Refused</span>
              </span>
            </li>
          ))}
          <li data-new className="grid grid-cols-[1fr_auto] items-center gap-4 bg-rec px-4 py-3">
            <span className="font-mono text-sm">new wallet 0x02aa…f19c</span>
            <span className="text-sm font-medium">Refused on arrival</span>
          </li>
        </ul>
      </div>
    </section>
  )
}
