import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'v2 · agentag',
  description: 'agentag v2: bonded owners, mandates enforced by the vault that holds the agent\'s money, tab payments, and ML-DSA-87 for every signature.',
}

const BASESCAN = 'https://sepolia.basescan.org/address/'
const CONTRACTS = [
  ['MLDSAVerifier (ML-DSA-87)', '0x4974927d9f01364aa83cdf3efd4c86f490d0acfa'],
  ['OwnerRegistry', '0xfd89108dd7dde89ecbb4b85b86a5b869a39f4b5a'],
  ['MandateVault', '0x9d9aa785501f2b01d60fba251f50d38261d40105'],
] as const

const POINTS: [string, string][] = [
  ['Owners post a bond', 'Making an owner costs money now. Two approved, bonded merchants can report one; after a two-minute challenge window with no appeal, the ban is final and the bond is slashed to them.'],
  ['The vault enforces the mandate', 'The agent\'s money sits in a vault. It refuses anything outside the mandate on-chain: wrong merchant, over the cap, expired, revoked, or an owner who is banned.'],
  ['Tabs, not a transaction per call', 'One on-chain signature locks a tab for a merchant; each call is paid with an off-chain voucher. The merchant closes the tab with the last voucher and the rest goes back to the vault.'],
  ['Trust is earned on-chain', 'New owners start at tier 0 with a small daily limit. History with two merchants and paid tabs move them up; the registry charges each new tab against the limit.'],
  ['ML-DSA-87 for every signature', 'Owners, agents, merchants and the governor all sign with ML-DSA-87 (FIPS 204, CNSA 2.0), verified on-chain. An owner\'s key is derived from their passkey\'s PRF output, in the browser.'],
]

export default function V2() {
  return (
    <main className="mx-auto max-w-[1100px] px-4 pb-24 pt-28 sm:px-6">
      <p className="hud text-pastel">agentag v2 · Base Sepolia</p>
      <h1 className="mt-4 text-5xl font-semibold tracking-[-0.04em] text-white sm:text-7xl">Bonded owners.<br />Enforced mandates.</h1>
      <p className="mt-6 max-w-[720px] text-lg text-ink-2">
        v1 checks an agent at the merchant. v2 closes the two gaps that leaves: owners were free to make, and a mandate only bound the merchants that chose to check it. v2 runs next to v1; the v1 demo is unchanged.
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
        <h2 className="text-2xl font-semibold text-white">Contracts on Base Sepolia</h2>
        <p className="mt-2 text-sm text-ink-2">On Base Sepolia because Sepolia L1 now prices contract code too high for the 14.6 KB ML-DSA-87 verifier. ENS names stay on Sepolia.</p>
        <div className="mt-5 space-y-2">
          {CONTRACTS.map(([name, address]) => (
            <a key={address} href={`${BASESCAN}${address}`} target="_blank" rel="noreferrer" className="px flex flex-wrap items-center justify-between gap-2 bg-deep px-5 py-3 text-sm hover:bg-white/5">
              <span className="text-white">{name}</span>
              <span className="font-mono text-pastel">{address}</span>
            </a>
          ))}
        </div>
      </section>
    </main>
  )
}
