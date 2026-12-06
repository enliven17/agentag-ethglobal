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
  status?: string | null
  endpoint: string | null
  owner: string | null
  mandate: { cap: string; expiry: number; revoked: boolean; scope: string[] } | null
  reputation: { receipts: number; spent: string; reporters: number; banned: boolean; history: Entry[] } | null
  trust?: { tier: 'new' | 'established' | 'banned'; receipts: number; firstSeen: number | null; spentToday: string; dailyLimit: string | null; remainingToday: string | null } | null
  payments?: { chainId: number; token: string | null; label: string }[] | null
  accounts?: { chainId: number; account: string; valid: boolean; detail: string }[] | null
  delegation?: { resolver: string; keys: string[] } | null
  checks: { id: string; ok: boolean; label: string; detail?: string; optional?: boolean }[]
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
    <main className="px-3 pb-24 pt-20 sm:px-4">
      <Header name={name} verdict={data?.verdict} failed={!!error} />
      {error ? <Failure message={error} /> : data ? <Report {...data} /> : <ReportSkeleton />}
    </main>
  )
}

// The agent's name, big, with what it resolves to and the verdict; the next lookup sits beside it
function Header({ name, verdict: v, failed }: { name: string; verdict?: Verdict; failed: boolean }) {
  const [label, ...rest] = name.split('.')
  const passed = v ? v.checks.filter((c) => c.ok).length : 0
  return (
    <section className="px mb-3 grid items-end gap-8 bg-deep p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex min-w-0 items-center gap-5 sm:gap-7">
        <PixelMark radius={9} spin={!!v?.allowed} mono={!!v && !v.allowed} className={clsx('size-16 shrink-0 sm:size-20', v && !v.allowed && 'text-rec')} />
        <div className="min-w-0">
          <h1 className="truncate text-[clamp(2rem,4.4vw,3.6rem)] font-semibold leading-none tracking-[-0.04em] text-white">
            {label}
            {rest.length > 0 && <span className="font-light text-pastel">.{rest.join('.')}</span>}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
            {v ? (
              <span className={clsx('px px-sm px-3 py-1.5 font-medium', v.allowed ? 'bg-white text-navy' : 'bg-rec text-white')}>
                {v.allowed ? 'Safe to transact with' : 'Do not transact'} · {passed} of {v.checks.length}
              </span>
            ) : failed ? (
              <span className="px px-sm bg-rec px-3 py-1.5 font-medium text-white">Could not check</span>
            ) : (
              <span className="skeleton px px-sm h-8 w-48" />
            )}
            {v?.address && (
              <a href={`https://sepolia.etherscan.io/address/${v.address}`} target="_blank" rel="noreferrer" className="font-mono hover:text-white">
                {short(v.address)}
              </a>
            )}
            {v && (
              <span>
                owned under <span className="font-mono text-white">{v.parent}</span>
              </span>
            )}
          </div>
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm text-ink-3">Check another agent</p>
        <Lookup initial={name} />
      </div>
    </section>
  )
}

function ReportSkeleton() {
  return (
    <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]" aria-busy>
      <div className="px bg-deep p-7">
        <div className="skeleton h-5 w-24" />
        <div className="mt-6 space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-11" style={{ animationDelay: `${i * 80}ms` }} />
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <div className="skeleton px h-48" />
        <div className="skeleton px h-64" />
      </div>
    </div>
  )
}

function Failure({ message }: { message: string }) {
  return (
    <div className="px bg-deep p-8">
      <PixelMark radius={8} mono className="size-12 text-rec" />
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
  const payments = v.payments ?? []
  const accounts = v.accounts ?? []
  const delegatedKeys = v.delegation?.keys ?? []

  return (
    <div ref={root} className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
      <section data-panel className="px bg-deep p-7">
        <h2 className="font-semibold tracking-tight">Checks</h2>

        <ul className="mt-5 space-y-1">
          {v.checks.map((c) => (
            <li key={c.id} data-check className="flex items-center gap-3 px-3 py-3 text-sm odd:bg-card-2">
              <span data-tick>
                <Tick ok={c.ok} />
              </span>
              <span className={clsx('flex-1', !c.ok && (c.optional ? 'text-ink-3' : 'text-rec'))}>{c.label}{c.optional && ' (optional)'}</span>
              {c.detail && <span className="truncate font-mono text-xs text-ink-3">{c.id === 'budget' ? `${hbar(c.detail.split(' ')[0])} left` : c.id === 'mandate' ? new Date(c.detail).toLocaleDateString() : c.id === 'name' ? short(c.detail) : c.detail}</span>}
            </li>
          ))}
        </ul>

        <div data-verdict className={clsx('px mt-6 flex items-center justify-between px-5 py-4 text-white', v.allowed ? 'bg-periwinkle' : 'bg-rec')}>
          <span className="font-medium">{v.allowed ? 'Safe to transact with' : 'Do not transact'}</span>
          <span className="text-sm opacity-80">{v.checks.filter((c) => c.ok).length} of {v.checks.length} checks</span>
        </div>

        {v.context && (
          <div className="mt-6 px px-sm bg-card-2 p-5">
            <h2 className="text-sm font-medium">What this agent says it does</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{v.context}</p>
            {v.endpoint && (
              <a href={v.endpoint} target="_blank" rel="noreferrer" className="mt-3 inline-block font-mono text-xs text-white hover:underline">
                {v.endpoint}
              </a>
            )}
          </div>
        )}
        {v.status && <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">Status, written by the agent: {v.status}</p>}
      </section>

      <div className="space-y-3">
        <section data-panel className="px bg-deep p-7">
          <h2 className="font-semibold tracking-tight">Mandate</h2>
          {v.mandate ? (
            <>
              <p className="mt-5 text-3xl font-semibold tracking-tight text-white">{hbar(spent)}</p>
              <p className="text-sm text-ink-2">spent of {hbar(cap)}</p>
              <div className="mt-4 h-2 overflow-hidden bg-pastel-2">
                <div data-bar className="h-full bg-white" style={{ width: `${used}%` }} />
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
                  <span key={s} className="px px-sm bg-card-2 px-2.5 py-1 font-mono text-xs text-ink-2">
                    {s}
                  </span>
                ))}
              </div>
              <a href={`https://sepolia.etherscan.io/address/${mandate}`} target="_blank" rel="noreferrer" className="mt-5 block text-xs text-ink-3 hover:text-white">
                Mandate contract {short(mandate)}
              </a>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-2">No mandate was ever signed for this wallet.</p>
          )}
        </section>

        <section data-panel className="px bg-deep p-7">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold tracking-tight">Owner record</h2>
            <a href={`https://hashscan.io/testnet/topic/${topic}`} target="_blank" rel="noreferrer" className="font-mono text-xs text-ink-3 hover:text-white">
              HCS {topic}
            </a>
          </div>
          {v.reputation ? (
            <>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <Stat label="Payments" value={v.reputation.receipts} />
                <Stat label="Reporters" value={v.reputation.reporters} bad={v.reputation.reporters > 0} />
              </div>
              {v.trust?.tier === 'established' && <p className="mt-3 text-sm text-ink-2">Established owner</p>}
              {v.trust?.tier === 'new' && <p className="mt-3 text-sm text-ink-2">New owner · starter limit {hbar(v.trust.dailyLimit ?? '0')} a day, {hbar(v.trust.remainingToday ?? '0')} left today</p>}
              <ul className="mt-5 space-y-2" data-lenis-prevent>
                {v.reputation.history.slice(-8).reverse().map((e) => (
                  <li key={e.seq} className="flex items-start justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className={clsx('truncate', e.kind === 'report' && 'text-rec')}>{e.kind === 'report' ? e.reason : `Paid ${e.host}`}</p>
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
          <Link href="/console" data-panel className="block px bg-white p-6 text-sm font-medium text-navy transition-colors hover:bg-edge">
            Is this your agent? Open the owner console to sign a mandate.
          </Link>
        )}
        {(payments.length > 0 || accounts.length > 0 || delegatedKeys.length > 0) && (
          <section data-panel className="px bg-deep p-7">
            <h2 className="font-semibold tracking-tight">On ENS</h2>
            {payments.length > 0 && (
              <div className="mt-5">
                <h3 className="text-sm font-medium">Paid in</h3>
                <ul className="mt-3 space-y-2">
                  {payments.map((payment, i) => (
                    <li key={`${payment.chainId}:${payment.token}:${i}`} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-ink-2">{payment.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {accounts.length > 0 && (
              <div className="mt-5">
                <h3 className="text-sm font-medium">Accounts it operates</h3>
                <ul className="mt-3 space-y-2">
                  {accounts.map((account, i) => (
                    <li key={`${account.chainId}:${account.account}:${i}`} className="flex items-start gap-3 text-sm">
                      <Tick ok={account.valid} />
                      <div className="min-w-0">
                        <p className="text-ink-2"><span className="font-mono">{short(account.account)}</span> · chain {account.chainId}</p>
                        <p className="break-words font-mono text-xs text-ink-3">{account.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {delegatedKeys.length > 0 && (
              <div className="mt-5">
                <h3 className="text-sm font-medium">Records it may edit itself</h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {delegatedKeys.map((key) => (
                    <span key={key} className="px px-sm bg-card-2 px-2.5 py-1 font-mono text-xs text-ink-2">
                      {key}
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-sm text-ink-3">Delegated by its owner with ENSv2 resolver roles.</p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, bad }: { label: string; value: number; bad?: boolean }) {
  return (
    <div className="px px-sm bg-card-2 p-4">
      <p className={clsx('text-2xl font-semibold tracking-tight', bad ? 'text-rec' : 'text-white')}>{value}</p>
      <p className="text-xs text-ink-3">{label}</p>
    </div>
  )
}
