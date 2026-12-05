import Link from 'next/link'
import { Wordmark } from '@/components/Wordmark'

const STACK = ['ENSv2', 'Hedera HCS', 'x402', 'Passkeys', 'ML-DSA', 'ERC-8004']

export function Footer() {
  return (
    <footer className="mx-auto max-w-[1440px] px-4 pb-6 pt-36 sm:px-6">
      <div className="px bg-plate p-8 sm:p-10">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div className="flex items-center gap-3">
            <div>
              <Wordmark className="text-2xl text-white" ring={5} spin />
              <p className="text-sm text-ink-3">Identity before payment</p>
            </div>
          </div>
          <nav className="flex gap-8 text-sm">
            <div className="space-y-2">
              <Link href="/agent" className="block text-ink-2 hover:text-white">Check an agent</Link>
              <Link href="/console" className="block text-ink-2 hover:text-white">Owner console</Link>
              <Link href="/docs" className="block text-ink-2 hover:text-white">Docs</Link>
            </div>
            <div className="space-y-2">
              <a href="https://github.com/enliven17/mandate-ethglobal" target="_blank" rel="noreferrer" className="block text-ink-2 hover:text-white">Source</a>
              <a href="https://docs.ens.domains/ensip/25" target="_blank" rel="noreferrer" className="block text-ink-2 hover:text-white">ENSIP-25</a>
            </div>
          </nav>
        </div>
        <p className="mt-20 select-none leading-[0.8] text-white">
          <Wordmark className="text-[clamp(4rem,17vw,16rem)] tracking-[-0.06em]" ring={9} spin />
        </p>
        <div className="hud mt-8 flex flex-wrap gap-x-6 gap-y-2 text-ink-3">
          {STACK.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
      </div>
    </footer>
  )
}
