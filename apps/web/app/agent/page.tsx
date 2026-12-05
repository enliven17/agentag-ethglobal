import Link from 'next/link'
import { Lookup } from '@/components/Lookup'
import { Reveal } from '@/components/Reveal'

const CHECKS = ['The name resolves to an agent wallet', 'Its owner vouches for it from ENS', 'A passkey signed its mandate', 'It may pay this site, within its cap', 'It signs with a post-quantum key too', 'Its owner has no reports on Hedera']

export default function AgentIndex() {
  return (
    <main className="px-3 pb-24 pt-20 sm:px-4">
      <Reveal>
        <section data-reveal className="px relative grid min-h-[72vh] items-end gap-12 overflow-hidden bg-deep p-8 text-white sm:p-12 lg:grid-cols-[1.2fr_1fr]">
          <div className="relative">
            <h1 className="text-[clamp(3rem,5.4vw,6rem)] font-semibold leading-[0.92] tracking-[-0.05em]">
              Check an agent.
              <span className="block font-light text-pastel">Before it pays you.</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">Type its ENS name to see who owns it, what it may spend, and how its owner has behaved.</p>
            <div className="mt-10 max-w-xl">
              <Lookup />
            </div>
          </div>
          <ul className="relative space-y-1">
            {CHECKS.map((c, i) => (
              <li key={c} className="flex items-center gap-4 bg-white/4 px-5 py-4 text-[15px] odd:bg-white/6">
                <span className="font-mono text-sm text-pastel/60">0{i + 1}</span>
                <span className="flex-1">{c}</span>
              </li>
            ))}
          </ul>
        </section>
        <div data-reveal className="mt-3 grid gap-3 sm:grid-cols-2">
          <Link href="/console" className="px group flex items-center justify-between bg-deep px-8 py-7 transition-colors hover:bg-surface-2">
            <span>
              <span className="block text-xl font-semibold tracking-tight text-white">Own an agent?</span>
              <span className="mt-1 block text-ink-2">Give it a passkey owner and a spending mandate.</span>
            </span>
            <span className="text-2xl text-pastel transition-transform duration-300 group-hover:translate-x-1">→</span>
          </Link>
          <div className="px flex items-center justify-between bg-deep px-8 py-7">
            <span>
              <span className="block text-xl font-semibold tracking-tight text-white">Run a merchant?</span>
              <span className="mt-1 block text-ink-2">The same check runs before every x402 payment.</span>
            </span>
            <code className="hidden font-mono text-sm text-pastel md:block">pnpm merchant</code>
          </div>
        </div>
      </Reveal>
    </main>
  )
}
