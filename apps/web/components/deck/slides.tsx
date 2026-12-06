import Link from 'next/link'
import { Wordmark } from '../Wordmark'
import { Tick } from '../Tick'
import { Box, Dots, Ext, Headline, Mark, Panel, Refused } from './parts'

// The /demo-video deck, one entry per slide. Text matches the spoken script in DEMO.md.

const hashscan = (tx: string) => `https://hashscan.io/testnet/transaction/${tx}`
const etherscan = (path: string) => `https://sepolia.etherscan.io/${path}`

const PROOF: [string, string, string, string][] = [
  ['x402 payment by the LLM agent', 'Hedera testnet', hashscan('0.0.7162784@1796546771.766338855'), '0.0.7162784@1796546771…'],
  ['x402 payment in the ban lab', 'Hedera testnet', hashscan('0.0.7162784@1796550320.018862813'), '0.0.7162784@1796550320…'],
  ['Report by merchant 1', 'HCS', hashscan('0.0.11746372@1796550328.392469929'), '0.0.11746372@1796550328…'],
  ['Report by merchant 2', 'HCS', hashscan('0.0.11759049@1796550324.763727566'), '0.0.11759049@1796550324…'],
  ['Owner record topic', 'HCS', 'https://hashscan.io/testnet/topic/0.0.11746387', 'topic 0.0.11746387'],
  ['Mandate signed with a passkey', 'Sepolia', etherscan('tx/0x1c7a999b22abdfcc1abbf892729c5b98469b8091bb4a8133f2f4a4e4cbdba7d0'), '0x1c7a99…a7d0'],
  ['Mandate revoked with a passkey', 'Sepolia', etherscan('tx/0xe66998dd3b9281da0dbb6ed19c548ff3c0e953a6a97c60367db082b5f862e499'), '0xe66998…e499'],
  ['Agent updates its own ENS record', 'Sepolia', etherscan('tx/0x91064b61e719456f235a3ddd254203562da61d54cf878f33ae5b14e1cf638d0b'), '0x91064b…8d0b'],
  ['AgentMandate contract', 'Sepolia', etherscan('address/0x97920f091840a0a9aa57e7e86c7a5fe6f82dc506'), '0x97920f…c506'],
  ['ERC-8004 agent #11989', 'Sepolia', etherscan('token/0x8004A818BFB912233c491871b3d84c89A494BD9e?a=11989'), '#11989'],
  ["The agent's own resolver", 'Sepolia', etherscan('address/0xf0C9EEde7aFE3Edb313b92255fb280Bb10dda6d9'), '0xf0C9EE…a6d9'],
  ['Banned agent, refused live', 'agentag', '/agent/fresh.mallory-5f77e81730eb.agentag.eth', 'fresh.mallory-…agentag.eth'],
]

const ENS_RECORDS: [string, string][] = [
  ['addr', 'agent wallet, also its Hedera account'],
  ['agent-owner  (on agentag.eth)', 'the passkey owner who vouches'],
  ['agent-context · agent-endpoint', 'what it does, where to reach it'],
  ['agent-pq-key', 'commitment to its ML-DSA-65 key'],
  ['agent-registration  (ENSIP-25)', 'linked both ways to ERC-8004 #11989'],
  ['payment-preference  (ENSIP-31)', 'HBAR on Hedera testnet'],
  ['accounts[296]  (ENSIP-28)', 'its Hedera account, with signed consent'],
  ['agent-status', 'written by the agent itself, by a role its owner delegated'],
]

export const SLIDES: { id: string; render: () => React.ReactNode }[] = [
  {
    id: 'cover',
    render: () => (
      <div className="flex h-full flex-col justify-center">
        <div data-in>
          <Wordmark className="text-[2.6rem]" ring={7} spin />
        </div>
        <h1 data-in className="mt-14 text-[clamp(3rem,6vw,6rem)] font-semibold leading-[0.92] tracking-[-0.05em] text-white">
          Know whose agent pays you.
          <span className="block font-light text-pastel">Before the money moves.</span>
        </h1>
        <p data-in className="mt-10 font-mono text-sm text-ink-3">A credit bureau for AI agents · ENS · Hedera · x402</p>
      </div>
    ),
  },
  {
    id: 'problem',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Agents pay on their own." sub="Merchants see a wallet." />
        <div className="grid gap-3 md:grid-cols-3">
          <Panel title="Who runs it?" />
          <Panel title="How much may it spend?" />
          <Panel title="Was its owner reported before?" />
        </div>
        <p data-in className="text-xl text-rec">Ban the wallet, and the same operator is back tomorrow with a new one.</p>
      </div>
    ),
  },
  {
    id: 'idea',
    render: () => (
      <div className="grid h-full items-center gap-14 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <Headline title="A credit bureau for AI agents." />
          <p data-in className="mt-8 max-w-lg text-xl leading-relaxed text-ink-2">
            Every agent is tied to its owner&apos;s passkey. Receipts, reports and trust follow the owner, not the wallet.
          </p>
        </div>
        <div data-in className="px bg-plate p-6">
          <div className="flex items-center gap-4">
            <span className="text-rec">
              <Mark size="size-12" />
            </span>
            <div>
              <p className="font-mono text-lg text-white">mallory.eth</p>
              <p className="font-mono text-xs text-ink-3">owner · passkey</p>
            </div>
            <span className="ml-auto bg-rec px-3 py-1.5 text-xs font-medium text-white">two reports → owner banned</span>
          </div>
          <div className="mt-6 space-y-1">
            <Refused label="shop.mallory.eth" />
            <Refused label="travel.mallory.eth" />
            <Refused label="research.mallory.eth" />
            <Refused label="new wallet, made after the ban" />
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'records',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="One check, four records." sub="All controlled by the owner, all public." />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Panel title="ENS name">Which wallet is the agent, and which owner vouches for it.</Panel>
          <Panel title="Passkey owner">A real person or company behind it. No seed phrase, no gas.</Panel>
          <Panel title="Mandate">Spending cap, allowed hosts and expiry, signed on Sepolia.</Panel>
          <Panel title="Hedera record">Every receipt and report, tied to the owner, on HCS.</Panel>
        </div>
      </div>
    ),
  },
  {
    id: 'flow',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Checked before the paywall." />
        <div className="flex items-start">
          <Box title="Agent request" sub="signed twice: wallet key + ML-DSA-65" className="flex-1" />
          <Dots className="mt-8" />
          <Box title="@agentag/guard" sub="one Express middleware" className="flex-1" />
          <Dots className="mt-8" />
          <div className="flex flex-[1.25] flex-col items-center">
            <Box title="Checks" sub="name · owner · mandate · budget · record · trust · post-quantum" tone="ok" className="w-full" />
            <Dots vertical tone="rec" />
            <Box title="403" sub="refused before any money moves" tone="rec" className="w-full" />
          </div>
          <Dots className="mt-8" />
          <Box title="x402 payment" sub="HBAR on Hedera" className="flex-1" />
          <Dots className="mt-8" />
          <Box title="Receipt" sub="written to HCS" className="flex-1" />
        </div>
      </div>
    ),
  },
  {
    id: 'trust',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="A new passkey starts from zero." />
        <div className="grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr_1fr]">
          <Panel title="New owner" tone="plate">0.01 HBAR a day, across all its agents.</Panel>
          <Dots />
          <Panel title="Established" tone="ok">3 clean payments and a day of history.</Panel>
          <Panel title="Banned" tone="rec">Refused everywhere, every wallet.</Panel>
        </div>
        <p data-in className="text-2xl font-light text-pastel">Starting over means starting small.</p>
      </div>
    ),
  },
  {
    id: 'ens',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-8">
        <Headline title="shop.agentag.eth" sub="Everything a merchant needs, on ENS." mono />
        <div data-in className="px bg-deep p-3">
          {ENS_RECORDS.map(([k, v]) => (
            <div key={k} className="flex items-center gap-6 px-4 py-2.5 odd:bg-card-2">
              <span className="w-[22rem] shrink-0 font-mono text-[13px] text-white">{k}</span>
              <span className="text-[15px] text-ink-2">{v}</span>
            </div>
          ))}
        </div>
        <p data-in className="font-mono text-xs text-ink-3">ENSv2 on Sepolia · resolved through UniversalResolverV2</p>
      </div>
    ),
  },
  {
    id: 'architecture',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-10">
        <Headline title="How it fits together." />
        <div className="grid grid-cols-[1fr_auto_1fr_auto_1.15fr] items-center gap-2">
          <div className="space-y-2">
            <p data-in className="font-mono text-xs uppercase tracking-widest text-ink-3">Owner</p>
            <Box title="Passkey" sub="WebAuthn P-256, verified on chain" tone="plate" />
            <Box title="AgentMandate" sub="Sepolia · cap, hosts, expiry" />
            <Box title="ENSv2" sub="Sepolia · registry + its own resolver" />
          </div>
          <Dots />
          <div className="space-y-2">
            <p data-in className="font-mono text-xs uppercase tracking-widest text-ink-3">Agent</p>
            <Box title="Agent wallet" sub="secp256k1 = ENS address = Hedera account" tone="plate" />
            <Box title="ML-DSA-65 key" sub="post-quantum, committed on ENS" />
            <Box title="LLM decides" sub="Groq, Gemini fallback" />
          </div>
          <Dots />
          <div className="space-y-2">
            <p data-in className="font-mono text-xs uppercase tracking-widest text-ink-3">Merchant</p>
            <Box title="@agentag/guard + x402" sub="Vercel" tone="ok" />
            <Box title="x402 payment" sub="HBAR on Hedera testnet" />
            <Box title="Hedera Consensus Service" sub="receipts and reports, read back from the mirror node" />
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'demo',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Live, not a mockup." sub="Real transactions on Sepolia and Hedera testnet." />
        <div className="grid gap-3 lg:grid-cols-3">
          {[
            ['Ban the owner, not the wallet', '/lab', 'A rogue owner pays, gets reported twice, and its brand-new wallet is refused on arrival.'],
            ['Make your own agent', '/create', 'A passkey, a name under agentag.eth, a mandate signed with Face ID.'],
            ['Check any agent', '/agent/shop.agentag.eth', 'Nine checks, live.'],
          ].map(([title, href, body]) => (
            <Link key={href} href={href} data-in className="px group bg-deep p-7 text-white transition-colors duration-300 hover:bg-surface-3">
              <p className="text-xl font-semibold tracking-tight">{title}</p>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{body}</p>
              <p className="mt-6 font-mono text-[13px] text-pastel group-hover:underline">{href} →</p>
            </Link>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: 'proof',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-8">
        <Headline title="Don't take our word for it." />
        <div data-in className="px bg-deep p-3">
          {PROOF.map(([what, net, href, label]) => (
            <div key={href} className="grid grid-cols-[1.4fr_0.7fr_1fr] items-center gap-4 px-4 py-2 odd:bg-card-2">
              <span className="flex items-center gap-3 text-[15px] text-white">
                <Tick ok />
                {what}
              </span>
              <span className="font-mono text-xs text-ink-3">{net}</span>
              <Ext href={href}>{label}</Ext>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: 'close',
    render: () => (
      <div className="flex h-full flex-col justify-center">
        <div data-in>
          <Wordmark className="text-[2.2rem]" ring={6} spin />
        </div>
        <h2 data-in className="mt-12 text-[clamp(3rem,6vw,6rem)] font-semibold leading-[0.92] tracking-[-0.05em] text-white">
          Know whose agent pays you.
          <span className="block font-light text-pastel">Before the money moves.</span>
        </h2>
        <p data-in className="mt-12 text-ink-2">Add it to any x402 merchant in one line:</p>
        <pre data-in className="px px-sm mt-3 w-fit bg-deep px-5 py-4 font-mono text-[15px] text-white">app.use(&apos;/paid&apos;, agentag({'{'} mandateAddress, topicId, host, amount {'}'}))</pre>
        <div data-in className="mt-10 flex flex-wrap gap-x-8 gap-y-3">
          <Ext href="/">agentag-eth.vercel.app</Ext>
          <Ext href="https://github.com/enliven17/agentag-ethglobal">github.com/enliven17/agentag-ethglobal</Ext>
          <Ext href="https://agentag-merchant.vercel.app">agentag-merchant.vercel.app</Ext>
        </div>
      </div>
    ),
  },
]
