import Link from 'next/link'
import { Reveal } from '@/components/Reveal'
import { Lookup } from '@/components/Lookup'
import { HeroCard } from '@/components/HeroCard'
import { PixelMark } from '@/components/PixelMark'
import { LiveFeed } from '@/components/LiveFeed'

const STEPS = [
  {
    title: 'Passkey proves the owner',
    body: 'Face ID or a fingerprint creates a P-256 key in your device. Its hash is your owner id. No seed phrase, no extension.',
  },
  {
    title: 'ENS names the agent',
    body: 'Your agent lives under your name, like shop.ayse.eth. Text records publish what it does and point back to your owner id.',
  },
  {
    title: 'A mandate draws the limits',
    body: 'You sign a mandate on Ethereum with your passkey: spend at most 50 dollars, only on these sites, for one week. Revoke it any time.',
  },
  {
    title: 'Checked before every payment',
    body: 'When the agent pays over x402 on Hedera, the merchant resolves the name, reads the mandate and the owner record, then accepts or refuses.',
  },
]

export default function Home() {
  return (
    <main className="mx-auto max-w-6xl px-5 pb-32 pt-36">
      <section className="grid items-center gap-14 lg:grid-cols-[1.1fr_1fr]">
        <Reveal>
          <h1 data-reveal className="text-[clamp(2.6rem,6vw,4.6rem)] font-semibold leading-[0.98] tracking-[-0.04em] text-navy">
            Know whose agent is paying you.
          </h1>
          <p data-reveal className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">
            AI agents already pay each other on the open internet. This ties every agent to the real person or company behind it, so you can see who it belongs to, what it may spend and whether its owner has a clean record before any money moves.
          </p>
          <div data-reveal className="mt-9 max-w-md">
            <Lookup />
          </div>
        </Reveal>
        <HeroCard />
      </section>

      <section className="mt-40">
        <Reveal>
          <h2 data-reveal className="max-w-2xl text-4xl font-semibold tracking-[-0.03em] text-navy">Four pieces, one answer.</h2>
          <div className="mt-12 grid gap-4 sm:grid-cols-2">
            {STEPS.map((s, i) => (
              <article
                key={s.title}
                data-reveal
                className="group rounded-[var(--radius-card)] bg-card p-7 shadow-card transition-[transform,box-shadow] duration-500 ease-[var(--ease-out-soft)] hover:-translate-y-1 hover:shadow-pop"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm text-ink-3">{String(i + 1).padStart(2, '0')}</span>
                  <PixelMark radius={5 + i} className="size-8 transition-transform duration-700 ease-[var(--ease-out-soft)] group-hover:rotate-90" />
                </div>
                <h3 className="mt-10 text-xl font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-3 leading-relaxed text-ink-2">{s.body}</p>
              </article>
            ))}
          </div>
        </Reveal>
      </section>

      <section className="mt-40 grid items-center gap-12 lg:grid-cols-2">
        <Reveal>
          <h2 data-reveal className="text-4xl font-semibold tracking-[-0.03em] text-navy">The ban follows the owner, not the wallet.</h2>
          <p data-reveal className="mt-5 text-lg leading-relaxed text-ink-2">
            Merchants write receipts and reports to a public Hedera topic, keyed by the owner&apos;s passkey id. When an owner is reported by enough merchants, every agent they run is refused everywhere. Spinning up a fresh wallet changes nothing, because the mandate still points to the same owner.
          </p>
        </Reveal>
        <Reveal className="grid grid-cols-3 gap-3">
          {['shop', 'travel', 'research'].map((a) => (
            <div key={a} data-reveal className="rounded-[18px] bg-card p-4 shadow-card">
              <PixelMark radius={7} mono className="size-9 text-bad" />
              <p className="mt-6 truncate font-mono text-xs text-ink-2">{a}.owner.eth</p>
              <p className="mt-1 text-sm font-medium text-bad">Refused</p>
            </div>
          ))}
        </Reveal>
      </section>

      <Reveal className="mt-40">
        <div data-reveal>
          <LiveFeed title="Checks happening right now" />
        </div>
      </Reveal>

      <Reveal className="mt-16">
        <div data-reveal className="flex flex-col items-start justify-between gap-8 rounded-[28px] bg-navy p-10 text-white sm:flex-row sm:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Give your agent a name and a budget.</h2>
            <p className="mt-2 text-pastel">Create a passkey and sign your first mandate in under a minute.</p>
          </div>
          <Link href="/console" className="rounded-full bg-white px-6 py-3 text-sm font-medium text-navy transition-transform duration-300 hover:scale-[1.03]">
            Open the console
          </Link>
        </div>
      </Reveal>
    </main>
  )
}
