'use client'

import { useRef, useState } from 'react'
import clsx from 'clsx'
import { gsap, reducedMotion, useGSAP } from '@/lib/motion'
import { Tick } from '@/components/Tick'
import { PixelMark } from '@/components/PixelMark'

// Pinned while you scroll: one payment request walks through every check a merchant runs.
const CHECKS = [
  { label: 'Request signed by the agent key', detail: 'secp256k1 · 0x8a3f…c41d' },
  { label: 'Name resolves on ENS', detail: 'shop.ayse.eth' },
  { label: 'Owner ayse.eth vouches for it', detail: 'agent-owner record' },
  { label: 'Mandate is active', detail: 'expires in 6 days' },
  { label: 'Allowed to pay this site', detail: 'market.example' },
  { label: 'Within spending cap', detail: '12.4 of 50 HBAR' },
  { label: 'Owner record is clean', detail: 'HCS 0.0.51203' },
]
const BAD = 6 // the check a reported owner fails

export function ScrubChecks() {
  const root = useRef<HTMLElement>(null)
  const [progress, setProgress] = useState(0)
  const [reported, setReported] = useState(false)

  useGSAP(
    () => {
      if (reducedMotion()) return setProgress(1)
      const state = { p: 0 }
      gsap.to(state, {
        p: 1,
        ease: 'none',
        onUpdate: () => setProgress(Math.round(state.p * 200) / 200),
        scrollTrigger: { trigger: root.current, start: 'top top', end: '+=170%', pin: true, scrub: 0.5 },
      })
    },
    { scope: root },
  )

  const step = progress * (CHECKS.length + 1)
  const done = step >= CHECKS.length
  const failed = reported && step > BAD + 0.5
  const verdict = done ? (reported ? 'refused' : 'paid') : failed ? 'refused' : 'checking'

  return (
    <section ref={root} className="flex min-h-dvh items-center bg-deeper text-white">
      <div className="mx-auto grid w-full max-w-[1440px] items-center gap-12 px-4 py-24 sm:px-10 lg:grid-cols-[1fr_1.15fr]">
        <div>
          <h2 className="text-[clamp(2.6rem,5vw,4.8rem)] font-semibold leading-[0.95] tracking-[-0.045em]">
            Scroll one payment.
            <span className="block font-light text-pastel">Watch it get checked.</span>
          </h2>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-pastel/80">
            An agent asks a merchant for data and offers 0.001 HBAR over x402. Before the merchant takes it, seven questions get answered from ENS, Ethereum and Hedera.
          </p>
          <div className="mt-8 flex gap-1" role="group" aria-label="Owner history">
            {[false, true].map((r) => (
              <button
                key={String(r)}
                onClick={() => setReported(r)}
                className={clsx('hud px px-sm px-4 py-3 transition-colors duration-300', reported === r ? (r ? 'bg-rec text-white' : 'bg-white text-navy') : 'bg-white/8 text-pastel hover:bg-white/14')}
              >
                {r ? 'Reported owner' : 'Clean owner'}
              </button>
            ))}
          </div>
        </div>

        <div className="px bg-plate p-6 text-ink sm:p-8">
          <div className="flex items-center gap-4">
            <PixelMark radius={8} className={clsx('size-12 transition-colors', verdict === 'refused' && 'text-rec')} mono={verdict === 'refused'} />
            <div className="flex-1">
              <p className="font-mono font-medium">{reported ? 'shop.mallory.eth' : 'shop.ayse.eth'}</p>
              <p className="text-sm text-ink-3">GET /signal · 0.001 HBAR</p>
            </div>
            <span className="hud bg-rec px-2 py-1 text-white">402</span>
          </div>

          <ul className="mt-6 space-y-1">
            {CHECKS.map((c, i) => {
              const lit = step > i + 0.5
              const bad = reported && i === BAD && lit
              const skipped = failed && i > BAD
              return (
                <li
                  key={c.label}
                  className={clsx(
                    'flex items-center gap-3 px-3 py-3 text-sm transition-[opacity,background-color] duration-300',
                    lit ? 'opacity-100' : 'opacity-35',
                    bad ? 'bg-rec/10' : i % 2 ? '' : 'bg-card-2',
                  )}
                >
                  <Tick ok={!bad} pending={!lit || skipped} />
                  <span className={clsx('flex-1', bad && 'text-rec')}>{bad ? 'Owner was reported by 2 merchants' : c.label}</span>
                  <span className="hidden font-mono text-xs text-ink-3 sm:block">{bad ? '2 reporters' : c.detail}</span>
                </li>
              )
            })}
          </ul>

          <div className="mt-6 h-2 bg-pastel-2">
            <div className={clsx('h-full transition-colors', verdict === 'refused' ? 'bg-rec' : 'bg-white')} style={{ width: `${Math.min(100, progress * 100)}%` }} />
          </div>
          <div
            className={clsx(
              'px mt-4 flex items-center justify-between px-5 py-4 text-white transition-[background-color,opacity,transform] duration-500',
              verdict === 'paid' && 'bg-periwinkle',
              verdict === 'refused' && 'bg-rec',
              verdict === 'checking' && 'translate-y-2 bg-surface-3 opacity-70',
            )}
          >
            <span className="font-medium">{verdict === 'paid' ? 'Payment settled on Hedera' : verdict === 'refused' ? 'Refused before any money moved' : 'Checking'}</span>
            <span className="hud text-white/80">{verdict === 'paid' ? 'Receipt on HCS' : verdict === 'refused' ? 'Owner banned' : `${Math.min(CHECKS.length, Math.floor(step))} / ${CHECKS.length}`}</span>
          </div>
        </div>
      </div>
    </section>
  )
}
