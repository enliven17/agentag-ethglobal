'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { gsap } from 'gsap'
import { PixelMark } from '@/components/PixelMark'

// The owner's public record as it streams off the Hedera topic: receipts from merchants, and the odd report.
type Msg = { seq: number; kind: 'receipt' | 'report'; host: string; text: string; age: number }
const HOSTS = ['market.example', 'data.example', 'api.weather.example', 'news.example']
const START: Msg[] = [
  { seq: 204, kind: 'receipt', host: 'market.example', text: '0.001', age: 4 },
  { seq: 203, kind: 'receipt', host: 'data.example', text: '0.004', age: 19 },
  { seq: 201, kind: 'receipt', host: 'api.weather.example', text: '0.002', age: 47 },
  { seq: 198, kind: 'receipt', host: 'market.example', text: '0.001', age: 92 },
]
const DAYS = [3, 5, 4, 7, 6, 9, 8, 6, 11, 9, 12, 10, 14, 12]
const ROWS = 10
const THRESHOLD = 2

export function OwnerRecord({ className }: { className?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>(START)
  const [payments, setPayments] = useState(128)
  const [hover, setHover] = useState<number | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const seq = useRef(205)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => {
      const s = seq.current++
      // roughly one in nine messages is someone else's report, shown for contrast
      const report = s % 9 === 0
      const m: Msg = report
        ? { seq: s, kind: 'report', host: 'mallory.eth', text: 'Report', age: 0 }
        : { seq: s, kind: 'receipt', host: HOSTS[s % HOSTS.length], text: `0.00${1 + (s % 4)}`, age: 0 }
      if (!report) setPayments((p) => p + 1)
      setMsgs((prev) => [m, ...prev.map((p) => ({ ...p, age: p.age + 2 }))].slice(0, 5))
    }, 2200)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const first = list.current?.firstElementChild
    if (first) gsap.fromTo(first, { y: -12, opacity: 0, backgroundColor: 'rgba(174,187,224,0.22)' }, { y: 0, opacity: 1, backgroundColor: 'rgba(174,187,224,0)', duration: 1.1, ease: 'expo.out' })
  }, [msgs])

  const max = Math.max(...DAYS)
  const day = hover ?? DAYS.length - 1
  return (
    <div className={clsx('px flex flex-col overflow-hidden bg-deep text-white', className)}>
      <div className="flex items-center gap-4 border-b border-white/8 p-6">
        <div className="px px-sm grid size-14 shrink-0 place-items-center bg-white/6">
          <PixelMark radius={7} className="size-10" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-lg font-medium">ayse.eth</p>
          <p className="truncate font-mono text-[11px] text-pastel/60">owner 0x3b9e…d02c · HCS 0.0.51203</p>
        </div>
        <div className="text-right">
          <p className="hud text-pastel/60">Reports</p>
          <div className="mt-1.5 flex justify-end gap-1" aria-label={`0 of ${THRESHOLD} reports before a ban`}>
            {Array.from({ length: THRESHOLD }, (_, i) => (
              <span key={i} className="size-3 border border-pastel/40" />
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 divide-x divide-white/8 border-b border-white/8">
        {[
          ['Payments', payments.toString()],
          ['Merchants', '14'],
          ['Standing', 'Clean'],
        ].map(([k, v]) => (
          <div key={k} className="px-5 py-4">
            <p className="hud text-pastel/60">{k}</p>
            <p className="mt-1 text-[1.65rem] font-semibold leading-none tracking-tight tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <div className="p-6 pb-4">
        <div className="flex items-baseline justify-between">
          <p className="hud text-pastel/60">Spend · 14 days</p>
          <p className="font-mono text-[12px] tabular-nums">
            <span className="text-white">{(DAYS[day] * 0.1).toFixed(1)} HBAR</span>
            <span className="ml-2 text-pastel/50">{day === DAYS.length - 1 ? 'today' : `${DAYS.length - 1 - day}d ago`}</span>
          </p>
        </div>
        <div className="mt-3 flex h-24 items-end gap-[3px]" onMouseLeave={() => setHover(null)} aria-label="Spend per day over two weeks">
          {DAYS.map((d, i) => {
            const lit = Math.round((d / max) * ROWS)
            return (
              <div key={i} onMouseEnter={() => setHover(i)} className="flex h-full flex-1 cursor-crosshair flex-col-reverse gap-[2px]">
                {Array.from({ length: ROWS }, (_, k) => (
                  <span
                    key={k}
                    className={clsx(
                      'flex-1 transition-colors duration-200',
                      k >= lit ? 'bg-white/[0.035]' : i === day ? 'bg-white' : k === lit - 1 ? 'bg-pastel' : 'bg-periwinkle/55',
                    )}
                  />
                ))}
              </div>
            )
          })}
        </div>
      </div>

      <ul ref={list} className="mt-auto border-t border-white/8 px-3 py-2 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
        {msgs.map((m) => (
          <li key={m.seq} className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3 px-3 py-2.5 text-sm">
            <span className={clsx('px-1.5 py-0.5 font-mono text-[10px] tracking-wide', m.kind === 'report' ? 'bg-rec text-white' : 'bg-white/8 text-pastel')}>{m.kind === 'report' ? 'RPT' : 'RCT'}</span>
            <span className={clsx('truncate', m.kind === 'report' && 'text-rec')}>{m.kind === 'report' ? `Report on ${m.host}` : m.host}</span>
            <span className="font-mono text-[12px] tabular-nums text-white/90">{m.kind === 'report' ? 'other owner' : `${m.text} HBAR`}</span>
            <span className="w-14 text-right font-mono text-[11px] tabular-nums text-pastel/40">{m.age < 60 ? `${m.age}s` : `${Math.floor(m.age / 60)}m`}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
