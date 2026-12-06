import Link from 'next/link'
import { Wordmark } from '../Wordmark'
import { Tick } from '../Tick'
import { Box, Dots, Ext, Headline, Mark, Panel, Refused } from './parts'

// The /demo-video deck, one entry per slide. Text matches the spoken script in DEMO.md.

const hashscan = (tx: string) => `https://hashscan.io/testnet/transaction/${tx}`
const etherscan = (path: string) => `https://sepolia.etherscan.io/${path}`

const basescan = (tx: string) => `https://sepolia.basescan.org/tx/${tx}`

const PROOF: [string, string, string, string, 'Hedera testnet' | 'ENS and Sepolia' | 'v2 · Base Sepolia' | 'site'][] = [
  ['Owner bond, ML-DSA-87', 'Base Sepolia', basescan('0x97aff8b9107b41904e13ccf06c526c4d4ed29d114a2758c45e17dcfb6be25ae7'), '0x97aff8…5ae7', 'v2 · Base Sepolia'],
  ['Mandate signed with ML-DSA-87', 'Base Sepolia', basescan('0x277f71473351ae31d7346d48863dc570c740de32a2f97a8ce6000acef481cbfa'), '0x277f71…cbfa', 'v2 · Base Sepolia'],
  ['Payment the vault enforced', 'Base Sepolia', basescan('0x339398587856d12c655bb5997ddadee858b11905689a73063145d8ba5aa36afa'), '0x339398…6afa', 'v2 · Base Sepolia'],
  ['Report 1', 'Base Sepolia', basescan('0xc1ee6da2b97a7582b884208edac5a276b4c5a73ddd3df9c83acb1fcd2a23f815'), '0xc1ee6d…f815', 'v2 · Base Sepolia'],
  ['Report 2: banned, bond slashed', 'Base Sepolia', basescan('0x35f6fda37a1a56179aee1a1877e28aa5a28197ddd121375397ad22c155fe8219'), '0x35f6fd…8219', 'v2 · Base Sepolia'],
  ['x402 payment by the LLM agent', 'Hedera testnet', hashscan('0.0.7162784@1796546771.766338855'), '0.0.7162784@1796546771…', 'Hedera testnet'],
  ['x402 payment in the ban lab', 'Hedera testnet', hashscan('0.0.7162784@1796550320.018862813'), '0.0.7162784@1796550320…', 'Hedera testnet'],
  ['Report by merchant 1', 'HCS', hashscan('0.0.11746372@1796550328.392469929'), '0.0.11746372@1796550328…', 'Hedera testnet'],
  ['Report by merchant 2', 'HCS', hashscan('0.0.11759049@1796550324.763727566'), '0.0.11759049@1796550324…', 'Hedera testnet'],
  ['Owner record topic', 'HCS', 'https://hashscan.io/testnet/topic/0.0.11746387', 'topic 0.0.11746387', 'Hedera testnet'],
  ['Mandate signed with a passkey', 'Sepolia', etherscan('tx/0x1c7a999b22abdfcc1abbf892729c5b98469b8091bb4a8133f2f4a4e4cbdba7d0'), '0x1c7a99…a7d0', 'ENS and Sepolia'],
  ['Mandate revoked with a passkey', 'Sepolia', etherscan('tx/0xe66998dd3b9281da0dbb6ed19c548ff3c0e953a6a97c60367db082b5f862e499'), '0xe66998…e499', 'ENS and Sepolia'],
  ['Agent updates its own ENS record', 'Sepolia', etherscan('tx/0x91064b61e719456f235a3ddd254203562da61d54cf878f33ae5b14e1cf638d0b'), '0x91064b…8d0b', 'ENS and Sepolia'],
  ['AgentMandate contract', 'Sepolia', etherscan('address/0x97920f091840a0a9aa57e7e86c7a5fe6f82dc506'), '0x97920f…c506', 'ENS and Sepolia'],
  ['ERC-8004 agent #11989', 'Sepolia', etherscan('token/0x8004A818BFB912233c491871b3d84c89A494BD9e?a=11989'), '#11989', 'ENS and Sepolia'],
  ["The agent's own resolver", 'Sepolia', etherscan('address/0xf0C9EEde7aFE3Edb313b92255fb280Bb10dda6d9'), '0xf0C9EE…a6d9', 'ENS and Sepolia'],
  ['Banned agent, refused live', 'agentag', '/agent/fresh.mallory-5f77e81730eb.agentag.eth', 'fresh.mallory-…agentag.eth', 'site'],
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
        <Headline title="The problem." sub="Agents pay on their own. Merchants see a wallet." />
        <div className="grid gap-3 md:grid-cols-3">
          <Panel title="Who runs it?" />
          <Panel title="How much may it spend?" />
          <Panel title="Has its owner caused trouble before?" />
        </div>
        <p data-in className="text-xl text-rec">Wallets are free to create, so a banned agent can come back tomorrow as a new one.</p>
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
    id: 'live',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-7">
        <Headline title="Live, not a mockup." sub="End to end on Sepolia, ENSv2 and Hedera, with real x402 payments." />
        <div className="grid gap-3 md:grid-cols-3">
          {[
            ['11 / 11', 'live end-to-end tests'],
            ['20', 'scenario soak run'],
            ['9 / 9', 'checks for shop.agentag.eth'],
          ].map(([n, label]) => (
            <div key={label} data-in className="px px-sm flex items-baseline gap-4 bg-deep px-5 py-4">
              <span className="text-3xl font-semibold tracking-tight text-white">{n}</span>
              <span className="text-[15px] text-ink-2">{label}</span>
            </div>
          ))}
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {(['Hedera testnet', 'ENS and Sepolia', 'v2 · Base Sepolia'] as const).map((group) => (
            <div key={group} data-in className="px bg-deep p-3">
              <p className="px-4 pb-2 pt-1 font-mono text-xs uppercase tracking-widest text-ink-3">{group}</p>
              {PROOF.filter((r) => r[4] === group).map(([what, , href, label]) => (
                <div key={href} className="flex items-center gap-2.5 px-3 py-1.5 odd:bg-card-2">
                  <Tick ok />
                  <span className="flex-1 text-[13px] leading-tight text-white">{what}</span>
                  <Ext href={href}>{label}</Ext>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: 'pq',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="Post-quantum ready." sub="Every request is signed twice, once with ML-DSA-65 (FIPS 204)." />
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
        <Headline title="ENS is the agent’s identity." sub="shop.agentag.eth, resolved through UniversalResolverV2 on Sepolia." />
        <div data-in className="px bg-deep p-3">
          {ENS_RECORDS.map(([k, v]) => (
            <div key={k} className="flex items-center gap-6 px-4 py-2.5 odd:bg-card-2">
              <span className="w-[22rem] shrink-0 font-mono text-[13px] text-white">{k}</span>
              <span className="text-[15px] text-ink-2">{v}</span>
            </div>
          ))}
        </div>
        <p data-in className="text-[15px] text-ink-2">The owner lets the agent update its own status, and nothing else.</p>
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
    id: 'next',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-10">
        <Headline title="What's not solved yet." sub="Owners are still cheap to create." />
        <p data-in className="max-w-3xl text-lg leading-relaxed text-ink-2">An owner is just a passkey, and anyone can make a new one. Before mainnet:</p>
        <div className="space-y-2">
          {[
            ['Handled', 'Fake reporters', 'Only trusted merchant accounts can count toward a ban.'],
            ['v2 live', 'Owner bonds', 'Owners post a bond that a ban takes away, signed with ML-DSA-87 (Base Sepolia).'],
            ['Started', 'Starter limits', 'New owners start with small spending limits (0.01 HBAR a day, live on the merchant).'],
            ['v2 live', 'Wallet-enforced mandates', 'A vault holds the agent’s funds and refuses payments outside the mandate on-chain.'],
          ].map(([state, title, text]) => (
            <div key={title} data-in className="px px-sm flex items-center gap-5 bg-deep px-5 py-4">
              <span className={state === 'Next' ? 'w-20 shrink-0 bg-surface-3 px-2 py-1 text-center font-mono text-xs text-ink-2' : 'w-20 shrink-0 bg-periwinkle px-2 py-1 text-center font-mono text-xs text-white'}>{state}</span>
              <span className="w-64 shrink-0 text-[15px] font-semibold text-white">{title}</span>
              <span className="text-[15px] text-ink-2">{text}</span>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: 'records',
    render: () => (
      <div className="flex h-full flex-col justify-center gap-12">
        <Headline title="How we solve it." sub="One check against public records, before any money moves." />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Panel title="ENS name">Says which wallet the agent is and which owner vouches for it.</Panel>
          <Panel title="Passkey owner">Ties the agent to its owner, with no seed phrase and no gas.</Panel>
          <Panel title="Mandate">An on-chain cap, the hosts it may pay, and when it expires.</Panel>
          <Panel title="Hedera record">Every receipt and report, tied to the owner rather than the wallet.</Panel>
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
