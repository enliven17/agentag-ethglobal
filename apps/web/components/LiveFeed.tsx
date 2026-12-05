'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { gsap } from 'gsap'
import clsx from 'clsx'
import { api } from '@/convex/_generated/api'
import { liveEnabled } from './ConvexClientProvider'
import { Tick } from './Tick'

function ago(ms: number) {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000))
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`
}

function Feed({ name }: { name?: string }) {
  const rows = useQuery(api.checks.latest, { name })
  const list = useRef<HTMLUListElement>(null)
  const seen = useRef(new Set<string>())

  // only rows that just arrived slide in; the first render fades the whole list once
  useEffect(() => {
    if (!rows || !list.current) return
    const first = seen.current.size === 0
    const fresh = Array.from(list.current.querySelectorAll<HTMLElement>('[data-id]')).filter((el) => !seen.current.has(el.dataset.id!))
    fresh.forEach((el) => seen.current.add(el.dataset.id!))
    if (fresh.length) gsap.fromTo(fresh, { opacity: 0, y: first ? 16 : -16, backgroundColor: first ? 'transparent' : 'var(--color-pastel-2)' }, { opacity: 1, y: 0, backgroundColor: 'transparent', duration: first ? 0.7 : 1.4, ease: 'expo.out', stagger: first ? 0.05 : 0 })
  }, [rows])

  if (rows === undefined)
    return (
      <div className="space-y-2" aria-busy>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton h-14 rounded-xl" />
        ))}
      </div>
    )
  if (!rows.length) return <p className="text-sm text-ink-2">No checks yet. The first one will appear here the moment it happens.</p>
  return (
    <ul ref={list} className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r._id} data-id={r._id} className="flex items-center gap-3 rounded-xl px-2 py-3">
          <Tick ok={r.allowed} />
          <div className="min-w-0 flex-1">
            <Link href={`/agent/${r.name}`} className="block truncate font-mono text-sm hover:text-white">
              {r.name}
            </Link>
            <p className={clsx('truncate text-xs', r.allowed ? 'text-ink-3' : 'text-bad')}>
              {r.allowed ? `${r.passed} of ${r.total} checks passed` : r.failed[0]}
              {r.host ? ` at ${r.host}` : ''}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-ink-2">{r.source === 'merchant' ? 'At payment' : 'Lookup'}</p>
            <p className="font-mono text-[11px] text-ink-3">{ago(r._creationTime)}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function LiveFeed({ name, title }: { name?: string; title: string }) {
  if (!liveEnabled) return null
  return (
    <section className="px bg-plate p-7">
      <h2 className="hud flex justify-between text-ink-3"><span>{title}</span><span className="text-rec">Live</span></h2>
      <div className="mt-4">
        <Feed name={name} />
      </div>
    </section>
  )
}
