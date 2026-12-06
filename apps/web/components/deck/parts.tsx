import Link from 'next/link'
import clsx from 'clsx'
import { PixelMark } from '../PixelMark'
import { Tick } from '../Tick'

// Building blocks for the /demo-video deck, in the site's own visual language

export function Headline({ title, sub, mono }: { title: string; sub?: string; mono?: boolean }) {
  return (
    <h2 data-in className={clsx('font-semibold leading-[0.95] tracking-[-0.045em] text-white', mono ? 'font-mono text-[clamp(2.4rem,4.6vw,4.4rem)] tracking-[-0.03em]' : 'text-[clamp(2.6rem,5vw,4.8rem)]')}>
      {title}
      {sub && <span className="block font-sans font-light tracking-[-0.045em] text-pastel">{sub}</span>}
    </h2>
  )
}

export function Panel({ title, children, tone = 'deep', className }: { title?: string; children?: React.ReactNode; tone?: 'deep' | 'plate' | 'rec' | 'ok'; className?: string }) {
  return (
    <div
      data-in
      className={clsx(
        'px p-6 text-white',
        tone === 'deep' && 'bg-deep',
        tone === 'plate' && 'bg-plate',
        tone === 'rec' && 'bg-rec/15 ring-1 ring-rec/40',
        tone === 'ok' && 'bg-periwinkle/25',
        className,
      )}
    >
      {title && <p className="text-lg font-semibold tracking-tight">{title}</p>}
      {children && <div className={clsx('text-[15px] leading-relaxed text-ink-2', title && 'mt-2')}>{children}</div>}
    </div>
  )
}

// a box in a diagram: title plus a small mono sublabel
export function Box({ title, sub, tone = 'deep', className }: { title: string; sub?: string; tone?: 'deep' | 'plate' | 'rec' | 'ok'; className?: string }) {
  return (
    <div data-in className={clsx('px px-sm px-4 py-3 text-white', tone === 'deep' && 'bg-deep', tone === 'plate' && 'bg-plate', tone === 'rec' && 'bg-rec/20 ring-1 ring-rec/50', tone === 'ok' && 'bg-periwinkle/30', className)}>
      <p className="text-[15px] font-semibold tracking-tight">{title}</p>
      {sub && <p className="mt-1 font-mono text-[11px] leading-snug text-ink-3">{sub}</p>}
    </div>
  )
}

// pixel connector, like the hero animation's dotted line
export function Dots({ vertical, className, tone = 'white' }: { vertical?: boolean; className?: string; tone?: 'white' | 'rec' }) {
  return (
    <div data-in className={clsx('flex shrink-0 items-center justify-center gap-1', vertical ? 'flex-col py-1' : 'px-1', className)} aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={clsx('size-1.5', tone === 'rec' ? 'bg-rec/70' : 'bg-white/35', i === 4 && (tone === 'rec' ? 'bg-rec' : 'bg-white'))} />
      ))}
    </div>
  )
}

export function Refused({ label }: { label: string }) {
  return (
    <div data-in className="flex items-center gap-3 bg-rec/10 px-4 py-3 text-sm">
      <Tick ok={false} />
      <span className="flex-1 font-mono text-white">{label}</span>
      <span className="text-rec">Refused</span>
    </div>
  )
}

export function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  const internal = href.startsWith('/')
  const cls = 'font-mono text-[13px] text-white underline-offset-4 hover:underline'
  return internal ? (
    <Link href={href} className={cls}>
      {children} →
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {children} ↗
    </a>
  )
}

export function Mark({ size = 'size-16' }: { size?: string }) {
  return <PixelMark radius={9} spin className={size} />
}
