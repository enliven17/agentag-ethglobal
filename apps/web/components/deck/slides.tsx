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
          <Panel title="Has its owner caused trouble before?" />
        </div>
        <p data-in className="text-xl text-rec">Wallets are free to create, so a banned agent comes back tomorrow as a new one.</p>
      </div>
    ),
  },
  {
    id: 'idea',
    render: () => (
      <div className="grid h-full items-center gap-14 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <Headline title="Identity before payment." />
          <p data-in className="mt-8 max-w-lg text-xl leading-relaxed text-ink-2">
            agentag ties every agent to its owner&apos;s passkey. Receipts and reports follow the owner, so a ban also blocks wallets created after it.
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
        <Headline title="One check, four records." sub="Checked before any money moves." />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Panel title="ENS name">Which wallet is the agent, and which owner vouches for it.</Panel>
          <Panel title="Passkey owner">Ties the agent to its owner. No seed phrase, no gas.</Panel>
          <Panel title="Mandate">Spending cap, allowed hosts and expiry, signed on Sepolia.</Panel>
          <Panel title="Hedera record">Every receipt and report, tied to the owner, on HCS.</Panel>
        </div>
      </div>
    ),
  },
  {
    id: 'pq',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Post-quantum ready." sub="Every request is signed twice." />
        <div className="flex items-start">
          <Box title="Agent request" sub="GET /signal" className="flex-1" />
          <Dots className="mt-8" />
          <div className="flex flex-[1.4] flex-col gap-2">
            <Box title="secp256k1" sub="the agent's wallet key" />
            <Box title="ML-DSA-65" sub="FIPS 204 · key committed on ENS" tone="ok" />
          </div>
          <Dots className="mt-8" />
          <Box title="Both must pass" sub="breaking one signature isn't enough to get paid" tone="plate" className="flex-1" />
        </div>
        <p data-in className="text-xl text-ink-2">After the NSA&apos;s December 2 advisory, that matters even more.</p>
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
    id: 'hedera',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Why Hedera." sub="Agents pay per request: it has to be cheap and fast." />
        <div className="grid gap-3 md:grid-cols-3">
          <Panel title="Pay in HBAR over x402">Every request is a real payment, settled in seconds for a fraction of a cent.</Panel>
          <Panel title="A public, ordered log">Every receipt and report goes to an HCS topic that can't be edited. Any merchant reads it from the mirror node, no infrastructure to run.</Panel>
          <Panel title="Same key, both chains">The agent's Hedera account uses the key behind its ENS address, so the merchant knows the payer is that agent.</Panel>
        </div>
      </div>
    ),
  },
  {
    id: 'live',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Live, not a mockup." sub="End to end on Sepolia, ENSv2 and Hedera, with real x402 payments." />
        <div className="grid gap-3 md:grid-cols-3">
          <Panel tone="ok">
            <span className="block text-5xl font-semibold tracking-tight text-white">11 / 11</span>
            <span className="mt-2 block">live end-to-end tests</span>
          </Panel>
          <Panel tone="plate">
            <span className="block text-5xl font-semibold tracking-tight text-white">20</span>
            <span className="mt-2 block">scenario soak run on real networks</span>
          </Panel>
          <Panel tone="plate">
            <span className="block text-5xl font-semibold tracking-tight text-white">9 / 9</span>
            <span className="mt-2 block">checks for shop.agentag.eth, live</span>
          </Panel>
        </div>
        <div data-in className="flex flex-wrap gap-x-8 gap-y-3">
          <Ext href="/lab">/lab</Ext>
          <Ext href="/create">/create</Ext>
          <Ext href="/agent/shop.agentag.eth">/agent/shop.agentag.eth</Ext>
        </div>
      </div>
    ),
  },
  {
    id: 'next',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-10">
        <Headline title="What's not solved yet." sub="Owners are still cheap to create." />
        <div className="space-y-2">
          {[
            ['Live', 'Fake reporters', 'Only trusted merchant accounts count toward a ban.'],
            ['Live', 'Starter limits', 'New owners start at 0.01 HBAR a day across all their agents.'],
            ['Next', 'Owner bonds', 'Owners post a bond, and a ban takes it away.'],
            ['Next', 'Wallet-enforced mandates', 'The cap, hosts and expiry enforced by the agent’s own wallet, not only by merchants that check.'],
            ['Next', 'Post-quantum owners', 'Owner keys derived from the passkey into ML-DSA, so no classical key guards money.'],
          ].map(([state, title, body]) => (
            <div key={title} data-in className="px px-sm flex items-center gap-5 bg-deep px-5 py-4">
              <span className={state === 'Live' ? 'w-14 shrink-0 bg-periwinkle px-2 py-1 text-center font-mono text-xs text-white' : 'w-14 shrink-0 bg-surface-3 px-2 py-1 text-center font-mono text-xs text-ink-2'}>{state}</span>
              <span className="w-64 shrink-0 text-[15px] font-semibold text-white">{title}</span>
              <span className="text-[15px] text-ink-2">{body}</span>
            </div>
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
