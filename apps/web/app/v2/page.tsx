import type { Metadata } from 'next'
import Link from 'next/link'
import { ChainContracts } from '@/components/ChainPicker'

export const metadata: Metadata = {
  title: 'v2 · agentag',
  description: 'Take payment from AI agents on any chain, and refuse the ones whose owner was banned on another. Bonded owners, enforced spending limits, USDC tabs.',
}

const POINTS: [string, string][] = [
  ['Banned once, refused everywhere', 'A ban belongs to the owner, not to a wallet or a chain. Before taking a payment on one chain, the merchant asks the registries on all of them.'],
  ['Owners post a bond', 'Making an owner costs USDC. Two approved, bonded merchants can report one; after a challenge window with no appeal, the ban is final and the bond goes to them.'],
  ['The vault enforces the mandate', 'The agent\'s USDC sits in a vault that refuses anything outside the mandate: wrong merchant, over the cap, expired, revoked, or an owner who is banned.'],
  ['Tabs, not a transaction per call', 'One transaction locks a tab for a merchant, then each call is paid with an off-chain voucher. The merchant collects the total and the rest goes back to the vault.'],
  ['Built for the quantum move', 'ML-DSA-87 signs everything that carries authority: bonds, mandates, revocations, bans. A session key signs the small payments, and can do nothing else.'],
  ['One middleware to install', 'The check, the 402 offer, the vouchers and the collecting are one Express middleware. Our own merchant runs on it.'],
]

export default function V2() {
  return (
    <main className="mx-auto max-w-[1100px] px-4 pb-24 pt-28 sm:px-6">
      <p className="hud text-pastel">agentag v2 · multichain testnet</p>
      <h1 className="mt-4 text-5xl font-semibold tracking-[-0.04em] text-white sm:text-7xl">Know the owner.<br />On every chain.</h1>
      <p className="mt-6 max-w-[720px] text-lg text-ink-2">
        Infrastructure for merchants that sell to AI agents. An agent pays in USDC from whatever chain it lives on. You find out first who owns it, what it may spend, and whether that owner was banned anywhere.
      </p>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/v2/lab" className="hud px bg-white px-5 py-3 text-navy">Run the v2 lab</Link>
        <Link href="/v2/create" className="hud px bg-deep px-5 py-3 text-white">Own a v2 agent</Link>
        <Link href="/docs#v2" className="hud px px-5 py-3 text-pastel hover:text-white">Read the docs</Link>
      </div>

      <section className="mt-16 grid gap-3 sm:grid-cols-2">
        {POINTS.map(([title, body]) => (
          <div key={title} className="px bg-deep p-6 sm:p-8">
            <h2 className="text-xl font-semibold text-white">{title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-2">{body}</p>
          </div>
        ))}
      </section>

      <section className="mt-16">
        <h2 className="text-2xl font-semibold text-white">Where it runs</h2>
        <p className="mt-2 text-sm text-ink-2">Testnets only, and not audited. Adding an EVM chain takes one line of configuration and one deployment.</p>
        <ChainContracts />
      </section>
    </main>
  )
}
