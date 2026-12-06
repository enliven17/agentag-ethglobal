'use client'

import { useRef } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { PixelMark } from './PixelMark'
import { Tick } from './Tick'

// Shared pieces for the step-by-step pages (/lab, /create), in the console's visual language

export type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; text: string }
  | { kind: 'done'; text: string; links?: Link[] }
  | { kind: 'error'; text: string }
export type Link = { label: string; href: string }

export const hashscan = (tx: string) => `https://hashscan.io/testnet/transaction/${tx}`
export const etherscan = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`

export function Aside({ title, sub, intro, items, active }: { title: string; sub: string; intro: string; items: string[]; active: number }) {
  return (
    <aside className="px relative overflow-hidden bg-deep p-8 text-white sm:p-12 lg:sticky lg:top-20 lg:h-[calc(100dvh-6rem)]">
      <div className="relative flex h-full flex-col">
        <h1 className="text-[clamp(2.8rem,4.6vw,5rem)] font-semibold leading-[0.92] tracking-[-0.05em]">
          {title}
          <span className="block font-light text-pastel">{sub}</span>
        </h1>
        <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-2">{intro}</p>
        <ol className="mt-auto space-y-1 pt-10">
          {items.map((t, i) => (
            <li key={t} className="flex items-center gap-4 bg-white/4 px-5 py-4 odd:bg-white/6">
              <span className="font-mono text-sm text-pastel/60">0{i + 1}</span>
              <span className="flex-1 text-[15px]">{t}</span>
              <span className={clsx('size-2.5 transition-colors duration-500', i < active ? 'bg-white' : 'bg-white/15')} />
            </li>
          ))}
        </ol>
      </div>
    </aside>
  )
}

export function Step({ n, title, done, locked, children }: { n: number; title: string; done?: boolean; locked?: boolean; children: React.ReactNode }) {
  return (
    <section data-step className={clsx('px bg-deep p-8 transition-opacity duration-500 sm:p-10', locked && 'pointer-events-none opacity-45')}>
      <div className="flex items-center gap-3">
        <span className={clsx('px px-sm grid size-9 place-items-center font-mono text-sm transition-colors duration-500', done ? 'bg-periwinkle text-white' : 'bg-surface-3 text-ink-2')}>{n}</span>
        <h2 className="text-2xl font-semibold tracking-tight text-white">{title}</h2>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  )
}

export function StatusLine({ status }: { status: Status }) {
  const ref = useRef<HTMLDivElement>(null)
  useGSAP(() => {
    if (status.kind !== 'idle') gsap.fromTo(ref.current, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' })
  }, [status])
  if (status.kind === 'idle') return null
  return (
    <div ref={ref} className={clsx('px px-sm mt-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm', status.kind === 'error' ? 'bg-rec/10 text-rec' : 'bg-white/8 text-white')}>
      {status.kind === 'busy' && <PixelMark radius={4} className="size-5 animate-spin [animation-duration:2.4s]" />}
      <span className="min-w-0 flex-1">{status.text}</span>
      {status.kind === 'done' &&
        status.links?.map((l) =>
          l.href.startsWith('/') ? (
            <Link key={l.href} href={l.href} className="font-medium hover:underline">
              {l.label}
            </Link>
          ) : (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="font-mono text-xs hover:underline">
              {l.label}
            </a>
          ),
        )}
    </div>
  )
}

export type CheckRow = { id: string; ok: boolean; label: string; optional?: boolean }

// the merchant's verdict, with the checks that decided it first
export function Checks({ checks, focus }: { checks: CheckRow[]; focus?: string[] }) {
  const rows = checks.filter((c) => !c.optional || c.ok)
  const sorted = [...rows].sort((a, b) => Number(focus?.includes(b.id)) - Number(focus?.includes(a.id)) || Number(a.ok) - Number(b.ok))
  return (
    <ul className="mt-4 space-y-1">
      {sorted.map((c) => (
        <li key={c.id} className={clsx('flex items-center gap-3 px-3 py-2.5 text-sm odd:bg-card-2', focus?.includes(c.id) && !c.ok && 'bg-rec/10')}>
          <Tick ok={c.ok} />
          <span className={clsx('flex-1', !c.ok && 'text-rec')}>{c.label}</span>
        </li>
      ))}
    </ul>
  )
}

export function Input({ value, onChange, placeholder, mono, suffix }: { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; suffix?: string }) {
  return (
    <label className="px px-sm flex h-12 w-full min-w-0 items-center bg-white/6 px-4 transition-colors duration-300 focus-within:bg-white/12">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="none"
        className={clsx('h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3', mono && 'font-mono')}
      />
      {suffix && <span className="shrink-0 font-mono text-[15px] text-ink-3">{suffix}</span>}
    </label>
  )
}

export function Field({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div className="px px-sm mt-3 bg-white/6 p-4">
      <span className="text-xs text-ink-3">{label}</span>
      {href ? (
        <Link href={href} className="mt-1.5 block break-all font-mono text-sm text-white hover:underline">
          {value}
        </Link>
      ) : (
        <p className="mt-1.5 break-all font-mono text-sm">{value}</p>
      )}
    </div>
  )
}

export async function post<T>(base: string, path: string, body?: object): Promise<T> {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `server answered ${res.status}`)
  return data as T
}
