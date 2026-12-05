'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import clsx from 'clsx'
import { PixelMark } from './PixelMark'
import { Tick } from './Tick'
import { Lookup } from './Lookup'
import { LiveFeed } from './LiveFeed'

type Entry = { kind: 'receipt' | 'report'; name: string; host: string; amount?: string; reason?: string; reporter: string; at: string; seq: number }
type Verdict = {
  name: string
  parent: string
  address: string | null
  context: string | null
  endpoint: string | null
  owner: string | null
  mandate: { cap: string; expiry: number; revoked: boolean; scope: string[] } | null
  reputation: { receipts: number; spent: string; reporters: number; banned: boolean; history: Entry[] } | null
  checks: { id: string; ok: boolean; label: string; detail?: string }[]
  allowed: boolean
}
type Result = { verdict: Verdict; topic: string; mandate: string }

const hbar = (tiny: string | bigint) => `${(Number(tiny) / 1e8).toLocaleString('en', { maximumFractionDigits: 4 })} HBAR`
const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`

export function AgentReport({ name }: { name: string }) {
  const [data, setData] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`/api/verify?name=${encodeURIComponent(name)}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'Lookup failed')
        setData(body)
      })
      .catch((e) => e.name !== 'AbortError' && setError(e.message))
    return () => ctrl.abort()
  }, [name])

  return (
    <main className="mx-auto max-w-5xl px-5 pb-32 pt-32">
      <div className="mb-10 max-w-md">
        <Lookup initial={name} />
      </div>
      {error ? <Failure message={error} /> : data ? <Report {...data} /> : <ReportSkeleton />}
    </main>
  )
}

function ReportSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]" aria-busy>
      <div className="rounded-[var(--radius-card)] bg-card p-7 shadow-card">
        <div className="flex items-center gap-4">
          <div className="skeleton size-14 rounded-2xl" />
          <div className="flex-1 space-y-2.5">
            <div className="skeleton h-5 w-2/3" />
            <div className="skeleton h-4 w-1/3" />
          </div>
        </div>
        <div className="mt-8 space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-11 rounded-xl" style={{ animationDelay: `${i * 80}ms` }} />
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <div className="skeleton h-48 rounded-[var(--radius-card)]" />
        <div className="skeleton h-64 rounded-[var(--radius-card)]" />
      </div>
    </div>
  )
}

function Failure({ message }: { message: string }) {
  return (
    <div className="rounded-[var(--radius-card)] bg-card p-8 shadow-card">
      <PixelMark radius={8} mono className="size-12 text-bad" />
      <h2 className="mt-6 text-2xl font-semibold tracking-tight">We could not check this agent.</h2>
      <p className="mt-2 text-ink-2">{message}</p>
    </div>
  )
}

function Report({ verdict: v, topic, mandate }: Result) {
  const root = useRef<HTMLDivElement>(null)
  useGSAP(
    () => {
      const tl = gsap.timeline()
      tl.from('[data-panel]', { opacity: 0, y: 30, duration: 0.8, ease: 'expo.out', stagger: 0.1 })
        .from('[data-check]', { opacity: 0, x: -14, duration: 0.5, ease: 'expo.out', stagger: 0.09 }, 0.25)
        .from('[data-check] [data-tick]', { scale: 0, duration: 0.4, ease: 'back.out(3)', stagger: 0.09 }, 0.35)
        .from('[data-bar]', { scaleX: 0, transformOrigin: 'left', duration: 1.1, ease: 'expo.out' }, 0.4)
        .from('[data-verdict]', { opacity: 0, scale: 0.96, duration: 0.6, ease: 'expo.out' }, '-=0.6')
    },
    { scope: root },
  )

  const spent = BigInt(v.reputation?.spent ?? '0')
  const cap = BigInt(v.mandate?.cap ?? '0')
  const used = cap > 0n ? Math.min(100, Number((spent * 1000n) / cap) / 10) : 0

  return (
    <div ref={root} className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <section data-panel className="rounded-[var(--radius-card)] bg-card p-7 shadow-card">
        <div className="flex items-center gap-4">
          <PixelMark radius={9} mono={!v.allowed} className={clsx('size-14', !v.allowed && 'text-bad')} />
          <div className="min-w-0">
            <h1 className="truncate font-mono text-xl font-semibold">{v.name}</h1>
            <p className="text-sm text-ink-2">
              {v.address ? (
                <a href={`https://sepolia.etherscan.io/address/${v.address}`} target="_blank" rel="noreferrer" className="hover:text-navy">
                  {short(v.address)}
                </a>
              ) : (
                'No address on this name'
              )}
              {' · owned under '}
              <span className="font-mono">{v.parent}</span>
            </p>
          </div>
        </div>

        <ul className="mt-8 space-y-1">
          {v.checks.map((c) => (
            <li key={c.id} data-check className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm odd:bg-card-2">
              <span data-tick>
                <Tick ok={c.ok} />
              </span>
              <span className={clsx('flex-1', !c.ok && 'text-bad')}>{c.label}</span>
              {c.detail && <span className="truncate font-mono text-xs text-ink-3">{c.id === 'budget' ? `${hbar(c.detail.split(' ')[0])} left` : c.id === 'mandate' ? new Date(c.detail).toLocaleDateString() : c.id === 'name' ? short(c.detail) : c.detail}</span>}
            </li>
          ))}
        </ul>

        <div data-verdict className={clsx('mt-6 flex items-center justify-between rounded-2xl px-5 py-4 text-white', v.allowed ? 'bg-navy' : 'bg-bad')}>
          <span className="font-medium">{v.allowed ? 'Safe to transact with' : 'Do not transact'}</span>
          <span className="text-sm opacity-80">{v.checks.filter((c) => c.ok).length} of {v.checks.length} checks</span>
        </div>

        {v.context && (
          <div className="mt-6 rounded-2xl bg-card-2 p-5">
            <h2 className="text-sm font-medium">What this agent says it does</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{v.context}</p>
            {v.endpoint && (
              <a href={v.endpoint} target="_blank" rel="noreferrer" className="mt-3 inline-block font-mono text-xs text-navy hover:underline">
                {v.endpoint}
              </a>
            )}
          </div>
        )}
      </section>

      <div className="space-y-4">
        <section data-panel className="rounded-[var(--radius-card)] bg-card p-7 shadow-card">
          <h2 className="font-semibold tracking-tight">Mandate</h2>
          {v.mandate ? (
            <>
              <p className="mt-5 text-3xl font-semibold tracking-tight text-navy">{hbar(spent)}</p>
              <p className="text-sm text-ink-2">spent of {hbar(cap)}</p>
              <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-pastel-2">
                <div data-bar className="h-full rounded-full bg-navy" style={{ width: `${used}%` }} />
              </div>
              <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-ink-3">Expires</dt>
                  <dd className="mt-1">{new Date(v.mandate.expiry * 1000).toLocaleString()}</dd>
                </div>
                <div>
                  <dt className="text-ink-3">Status</dt>
                  <dd className="mt-1">{v.mandate.revoked ? 'Revoked by owner' : v.mandate.expiry * 1000 < Date.now() ? 'Expired' : 'Active'}</dd>
                </div>
              </dl>
              <div className="mt-5 flex flex-wrap gap-1.5">
                {(v.mandate.scope.length ? v.mandate.scope : ['any site']).map((s) => (
                  <span key={s} className="rounded-lg bg-card-2 px-2.5 py-1 font-mono text-xs text-ink-2">
                    {s}
                  </span>
                ))}
              </div>
              <a href={`https://sepolia.etherscan.io/address/${mandate}`} target="_blank" rel="noreferrer" className="mt-5 block text-xs text-ink-3 hover:text-navy">
                Mandate contract {short(mandate)}
              </a>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-2">No mandate was ever signed for this wallet.</p>
          )}
        </section>

        <section data-panel className="rounded-[var(--radius-card)] bg-card p-7 shadow-card">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold tracking-tight">Owner record</h2>
            <a href={`https://hashscan.io/testnet/topic/${topic}`} target="_blank" rel="noreferrer" className="font-mono text-xs text-ink-3 hover:text-navy">
              HCS {topic}
            </a>
          </div>
          {v.reputation ? (
            <>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <Stat label="Payments" value={v.reputation.receipts} />
                <Stat label="Reporters" value={v.reputation.reporters} bad={v.reputation.reporters > 0} />
              </div>
              <ul className="mt-5 space-y-2" data-lenis-prevent>
                {v.reputation.history.slice(-8).reverse().map((e) => (
                  <li key={e.seq} className="flex items-start justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className={clsx('truncate', e.kind === 'report' && 'text-bad')}>{e.kind === 'report' ? e.reason : `Paid ${e.host}`}</p>
                      <p className="truncate font-mono text-xs text-ink-3">{e.name}</p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-ink-3">{e.kind === 'receipt' && e.amount ? hbar(e.amount) : e.reporter}</span>
                  </li>
                ))}
                {!v.reputation.history.length && <li className="text-sm text-ink-2">No history yet. A first-time owner is clean but unproven.</li>}
              </ul>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-2">Nothing to read without a mandate owner.</p>
          )}
        </section>
        <div data-panel>
          <LiveFeed name={v.name} title="Recent checks of this agent" />
        </div>
        {!v.allowed && (
          <Link href="/console" data-panel className="block rounded-[var(--radius-card)] bg-pastel-2 p-6 text-sm text-navy transition-colors hover:bg-pastel/50">
            Is this your agent? Open the owner console to sign a mandate.
          </Link>
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, bad }: { label: string; value: number; bad?: boolean }) {
  return (
    <div className="rounded-2xl bg-card-2 p-4">
      <p className={clsx('text-2xl font-semibold tracking-tight', bad ? 'text-bad' : 'text-navy')}>{value}</p>
      <p className="text-xs text-ink-3">{label}</p>
    </div>
  )
}
