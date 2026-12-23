import type { Metadata } from 'next'
import { DocsNav, type DocGroup } from '@/components/docs/DocsNav'
import { Diagram } from '@/components/docs/Diagram'
import { Footer } from '@/sections/Footer'

export const metadata: Metadata = { title: 'Docs · agentag', description: 'How agentag checks an AI agent before it pays: ENS names, passkey mandates, hybrid post-quantum signatures and owner records on Hedera.' }

const GROUPS: DocGroup[] = [
  { group: 'Getting started', items: [{ id: 'overview', title: 'Overview' }, { id: 'quickstart', title: 'Quickstart' }] },
  {
    group: 'Concepts',
    items: [
      { id: 'architecture', title: 'Architecture' },
      { id: 'names', title: 'ENS names' },
      { id: 'mandates', title: 'Mandates' },
      { id: 'signatures', title: 'Post-quantum signatures' },
      { id: 'record', title: 'Owner record' },
      { id: 'trust', title: 'New owners earn trust' },
      { id: 'v2', title: 'v2: bonds, mandates, tabs' },
    ],
  },
  { group: 'Integrate', items: [{ id: 'merchant', title: 'Merchant guard' }, { id: 'api', title: 'Verify API' }] },
  { group: 'Reference', items: [{ id: 'records', title: 'ENS records' }, { id: 'deployments', title: 'Deployments' }] },
]

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 border-t border-white/8 pt-14 first:border-0 first:pt-0">
      <h2 className="text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">{title}</h2>
      <div className="docs mt-6">{children}</div>
    </section>
  )
}

const Code = ({ children }: { children: string }) => (
  <pre className="px my-6 overflow-x-auto bg-deeper p-5 font-mono text-[13px] leading-relaxed text-pastel">
    <code>{children.trim()}</code>
  </pre>
)

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="px my-6 overflow-x-auto bg-deeper">
      <table className="w-full min-w-[560px] text-left text-[14px]">
        <thead>
          <tr className="border-b border-white/8 text-ink-3">
            {head.map((h) => (
              <th key={h} className="px-5 py-3 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-white/5 last:border-0">
              {r.map((c, j) => (
                <td key={j} className="px-5 py-3 align-top text-ink-2">{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const M = ({ children }: { children: React.ReactNode }) => <code className="bg-white/8 px-1.5 py-0.5 font-mono text-[0.88em] text-white">{children}</code>

export default function Docs() {
  return (
    <>
      <main className="mx-auto max-w-[1440px] px-3 pt-24 sm:px-4">
        <section className="px bg-deep p-8 sm:p-12">
          <h1 className="text-[clamp(2.6rem,5vw,4.8rem)] font-semibold leading-[0.95] tracking-[-0.05em] text-white">
            Docs.
            <span className="block font-light text-pastel">Identity before payment.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-2">How a merchant learns whose agent is paying, what it may spend and how its owner has behaved, in one check before every x402 payment.</p>
        </section>

        <div className="mt-3 grid gap-3 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="px hidden bg-deep p-4 lg:block">
            <div className="sticky top-24">
              <DocsNav groups={GROUPS} />
            </div>
          </aside>

          <article className="px space-y-14 bg-deep p-6 sm:p-12">
            <Section id="overview" title="Overview">
              <p>
                AI agents now pay for things on their own over x402. A merchant sees a wallet and nothing else: not who runs it, how much it is allowed to spend, or whether its owner has
                been reported before. agentag answers those questions from public records the owner already controls.
              </p>
              <ul>
                <li><strong>ENS names the agent.</strong> <M>shop.melis.eth</M> resolves to the agent wallet, and the parent name vouches for the owner.</li>
                <li><strong>A passkey proves the owner.</strong> The owner signs a spending mandate with Face ID or a security key. No seed phrase, no gas.</li>
                <li><strong>A mandate sets the limits.</strong> Cap, allowed hosts and expiry live in the AgentMandate contract on Sepolia.</li>
                <li><strong>Hedera keeps the record.</strong> Payments settle over x402 on Hedera and every receipt and report lands on an HCS topic. Reports attach to the owner, so a new wallet does not escape them.</li>
                <li><strong>Signatures are post-quantum ready.</strong> Every request carries an ML-DSA-65 signature next to the wallet signature, following the NSA advisory of December 2, 2026.</li>
              </ul>
            </Section>

            <Section id="quickstart" title="Quickstart">
              <p>You need Node 22+, pnpm, Foundry, a little Sepolia ETH and testnet HBAR. Every setup step writes to <M>.env</M> and skips work already done, so it is safe to rerun.</p>
              <Code>{`
pnpm install
pnpm keys        # creates the relayer and Hedera operator key, prints the address to fund
pnpm onchain     # topic, agent wallet, AgentMandate, ENSv2 names, mandate, post-quantum key
pnpm merchant    # x402 merchant on :4021 with the identity guard
pnpm agent       # the agent pays once, signed with both keys
pnpm dev         # this site on :3000
`}</Code>
              <p>Run the whole system end to end, quantum checks included, with <M>pnpm e2e</M> while the merchant and site are up.</p>
            </Section>

            <Section id="architecture" title="Architecture">
              <p>Three public systems, no database of record. The merchant reads ENS and the mandate on Sepolia, then reads the owner record on Hedera, before it lets x402 take the payment.</p>
              <Diagram
                title="Who reads what before an agent is paid"
                height={440}
                nodes={[
                  { id: 'owner', x: 20, y: 40, title: 'Owner', sub: 'passkey, melis.eth', tone: 'white' },
                  { id: 'mandate', x: 380, y: 40, title: 'AgentMandate', sub: 'Sepolia' },
                  { id: 'ens', x: 740, y: 40, title: 'ENSv2', sub: 'shop.melis.eth' },
                  { id: 'agent', x: 20, y: 300, title: 'Agent', sub: 'secp256k1 + ML-DSA', tone: 'white' },
                  { id: 'merchant', x: 380, y: 300, title: 'Merchant guard', sub: '9 checks' },
                  { id: 'hedera', x: 740, y: 300, title: 'Hedera', sub: 'x402 + HCS topic' },
                ]}
                links={[
                  { path: [[220, 78], [380, 78]], label: 'signs mandate' },
                  { path: [[120, 40], [120, 14], [840, 14], [840, 40]], label: 'names the agent', at: [480, 14] },
                  { path: [[220, 338], [380, 338]], label: 'request, 2 sigs', tone: 'white' },
                  { path: [[440, 300], [440, 116]], label: 'mandate', at: [440, 208] },
                  { path: [[540, 300], [540, 208], [800, 208], [800, 116]], label: 'name, keys', at: [670, 208] },
                  { path: [[580, 338], [740, 338]], label: 'x402 pay', tone: 'white' },
                  { path: [[840, 376], [840, 420], [480, 420], [480, 376]], label: 'owner record', at: [660, 420], tone: 'dim' },
                ]}
              />
            </Section>

            <Section id="names" title="ENS names">
              <p>
                Agents get subnames under their owner&apos;s name on ENSv2. The subname&apos;s address record is the agent wallet, the same secp256k1 key that holds its Hedera account. The parent
                name carries an <M>agent-owner</M> text record with the owner&apos;s passkey id, so the name and the on-chain mandate must agree on who the owner is.
              </p>
              <p>
                Names are resolved through UniversalResolverV2. Each owner gets its own registry and resolver under the parent, so the records live in contracts the owner controls. Agents can
                also publish an ENSIP-25 <M>agent-registration</M> record that points at their ERC-8004 identity.
              </p>
            </Section>

            <Section id="mandates" title="Mandates">
              <p>
                A mandate is what an owner allows one agent to do: a cap in tinybars, a comma-separated list of hosts and an expiry. The owner signs it with a WebAuthn passkey, P-256 checked on
                chain with OpenZeppelin&apos;s verifier, and a relayer submits it so the owner never needs gas.
              </p>
              <Diagram
                title="Issuing a mandate without gas or a seed phrase"
                height={200}
                nodes={[
                  { id: 'pk', x: 20, y: 60, title: 'Passkey', sub: 'Face ID, P-256', tone: 'white' },
                  { id: 'relay', x: 270, y: 60, title: 'Relayer', sub: 'pays the gas' },
                  { id: 'contract', x: 520, y: 60, title: 'AgentMandate', sub: 'verifies WebAuthn' },
                  { id: 'state', x: 770, y: 60, w: 170, title: '50 HBAR cap', sub: 'merchant host, 7 days', tone: 'ghost' },
                ]}
                links={[
                  { path: [[220, 98], [270, 98]] },
                  { path: [[470, 98], [520, 98]] },
                  { path: [[720, 98], [770, 98]] },
                ]}
              />
              <p>The owner id is <M>keccak256(qx, qy)</M> of the passkey public key. The same passkey can revoke the mandate at any time.</p>
            </Section>

            <Section id="signatures" title="Post-quantum signatures">
              <p>
                On December 2, 2026 the NSA urged operators and vendors to speed up their move to post-quantum cryptography. A wallet signature on secp256k1 is exactly what a capable quantum
                computer would forge, and an agent that can pay is a target worth forging. So every agent request is signed twice.
              </p>
              <Diagram
                title="Hybrid request signing: both halves must pass"
                height={300}
                nodes={[
                  { id: 'msg', x: 20, y: 112, w: 180, title: 'Request', sub: 'name, path, time', tone: 'white' },
                  { id: 'ecdsa', x: 270, y: 30, title: 'secp256k1', sub: 'x-agent-sig' },
                  { id: 'pq', x: 270, y: 194, title: 'ML-DSA-65', sub: 'x-agent-pq-sig' },
                  { id: 'addr', x: 540, y: 30, title: 'ENS addr', sub: 'recovers the wallet', tone: 'ghost' },
                  { id: 'commit', x: 540, y: 194, title: 'agent-pq-key', sub: 'sha3-256 matches', tone: 'ghost' },
                  { id: 'ok', x: 800, y: 112, w: 140, title: 'Allowed', sub: 'both pass', tone: 'white' },
                ]}
                links={[
                  { path: [[110, 112], [110, 68], [270, 68]] },
                  { path: [[110, 188], [110, 232], [270, 232]] },
                  { path: [[470, 68], [540, 68]] },
                  { path: [[470, 232], [540, 232]] },
                  { path: [[740, 68], [870, 68], [870, 112]] },
                  { path: [[740, 232], [870, 232], [870, 188]] },
                ]}
              />
              <ul>
                <li><strong>ML-DSA-65</strong> is the lattice signature from FIPS 204, at NIST security category 3.</li>
                <li><strong>ENS holds a commitment, not the key.</strong> The 1,952 byte public key travels in <M>x-agent-pq-key</M>. The record <M>agent-pq-key</M> stores <M>ml-dsa-65:&lt;sha3-256&gt;</M>, so writing it costs one short text record.</li>
                <li><strong>Crypto agility.</strong> The algorithm name is part of the record, so a later scheme replaces it without changing the contract or the resolver.</li>
                <li><strong>Hybrid, not either.</strong> Breaking secp256k1 alone, or ML-DSA alone, is not enough to pass as the agent.</li>
              </ul>
              <Table
                head={['Header', 'Content']}
                rows={[
                  [<M key="a">x-agent-name</M>, 'The agent ENS name'],
                  [<M key="b">x-agent-ts</M>, 'Unix seconds, rejected after five minutes'],
                  [<M key="c">x-agent-sig</M>, 'EIP-191 signature from the agent wallet'],
                  [<M key="d">x-agent-pq-key</M>, 'ML-DSA-65 public key, base64'],
                  [<M key="e">x-agent-pq-sig</M>, 'ML-DSA-65 signature over the same message, base64, context "agentag"'],
                ]}
              />
            </Section>

            <Section id="record" title="Owner record">
              <p>
                After each settled payment the merchant writes a receipt to the HCS topic. A merchant that is wronged writes a report. Both name the owner, not the wallet. When reports come from
                two distinct Hedera accounts, the owner is banned and every agent they own is refused, including wallets made after the ban.
              </p>
              <Diagram
                title="Two reporters ban the owner, not just the wallet"
                height={260}
                nodes={[
                  { id: 'r1', x: 20, y: 30, w: 180, title: 'Report', sub: 'merchant A' },
                  { id: 'r2', x: 20, y: 154, w: 180, title: 'Report', sub: 'merchant B' },
                  { id: 'topic', x: 270, y: 92, w: 180, title: 'HCS topic', sub: 'ordered, public' },
                  { id: 'owner', x: 520, y: 92, w: 180, title: 'Owner banned', sub: 'mallory.eth', tone: 'rec' },
                  { id: 'new', x: 770, y: 92, w: 170, title: 'New wallet', sub: 'refused on arrival', tone: 'ghost' },
                ]}
                links={[
                  { path: [[200, 68], [235, 68], [235, 112], [270, 112]], tone: 'rec' },
                  { path: [[200, 192], [235, 192], [235, 150], [270, 150]], tone: 'rec' },
                  { path: [[450, 130], [520, 130]], tone: 'rec' },
                  { path: [[700, 130], [770, 130]], tone: 'rec' },
                ]}
              />
            </Section>

            <Section id="trust" title="New owners earn trust">
              <p>
                A banned owner can make a new passkey, but it comes with no history. With the trust policy on, a new owner gets a starter allowance of 0.01 HBAR a day across all of its agents. It becomes established after three clean payments from trusted merchants and a day of history. The merchant reserves a new owner&apos;s allowance atomically before the paywall, so parallel requests can&apos;t overspend it.
              </p>
              <Table
                head={['Tier', 'What it may do']}
                rows={[
                  ['New', '0.01 HBAR a day, counted across every agent the owner runs'],
                  ['Established', 'Three clean payments and a day of history: the mandate alone decides'],
                  ['Banned', 'Refused everywhere, every wallet'],
                ]}
              />
            </Section>

            <Section id="v2" title="v2: bonds, an enforced mandate, tabs">
              <p>
                v2 runs next to v1 and closes its two gaps. Owners cost a bond to create, and the mandate is enforced by the vault that holds the agent&apos;s money, not only by the merchants that check it. Bonds and payments are in USDC. ML-DSA-87 (FIPS 204, CNSA 2.0) signs everything that carries authority, verified on-chain; a session key named in the mandate signs small payments and can do nothing else. It runs on Base Sepolia and Avalanche Fuji, and an owner banned on one is refused on both. ENS names are on Sepolia. Try it at <a className="text-white underline" href="/v2/lab">/v2/lab</a> and <a className="text-white underline" href="/v2/create">/v2/create</a>.
              </p>
              <Table
                head={['Piece', 'What it does']}
                rows={[
                  ['OwnerRegistry', 'Owners post a bond. Governor-approved, bonded merchants report. Two reports open a two-minute challenge window; an appeal goes to the governor, otherwise anyone finalizes the ban and the bond is slashed to the reporters. Unbonding waits a day'],
                  ['Trust tiers', 'New owners start at tier 0 with a small daily limit. An hour of history, two merchants and three paid tabs reach tier 1; an attestation or a large bond reaches tier 2. The registry charges every new tab against the limit'],
                  ['MandateVault', 'Holds the agent’s money. The agent consents to its owner once. A mandate has a cap, an expiry and a merchant allowlist; revoking or reissuing takes effect at once'],
                  ['Tabs', 'One on-chain open-tab signature locks USDC for one merchant; each call is paid with an off-chain voucher for the running total. The merchant closes the tab with the last voucher and the rest is refunded'],
                  ['Owner key from the passkey', 'The browser asks the passkey for its PRF output and derives the ML-DSA-87 owner key with HKDF. It signs the bond, the mandate and the revocation; the secret half never leaves the page'],
                ]}
              />
              <Code>{`
// the agent: GET answers 402 with the terms, POST pays
const r = await payOnceV2({ name: 'pq.agentag.eth', pqSeed }, new URL('https://agentag-merchant.vercel.app/v2/signal'))

// any merchant: every check the guard runs
const verdict = await v2.verifyAgentV2({ name, registry, vault, verifier, merchantId, amount })
`}</Code>
              <p>
                The paid call is a POST: an ML-DSA-87 signature is 4.6 KB and the key 2.6 KB, more than HTTP headers carry. <M>pnpm v2:deploy</M> brings the contracts and the demo agent up; <M>pnpm v2:demo</M> runs the whole story and writes <M>docs/v2-demo-run.json</M>.
              </p>
            </Section>

            <Section id="merchant" title="Merchant guard">
              <p>
                <M>@agentag/guard</M> puts the whole check in front of an x402 paywall as one Express middleware. It verifies the agent, both signatures, the owner record and, if you turn it on, the owner&apos;s trust tier. In an <M>onAfterVerify</M> hook, <M>payerIsAgent()</M> checks that the Hedera account paying holds the same key as the ENS address. Our own merchant runs on it.
              </p>
              <Code>{`
import { agentag, payerIsAgent } from '@agentag/guard'
import { DEFAULT_TRUST_POLICY } from '@agentag/core'

app.use('/paid', agentag({
  mandateAddress, topicId, host: 'shop.example', amount: 100_000n,
  verifyOptions: { trustPolicy: DEFAULT_TRUST_POLICY },
}))
// then the x402 paymentMiddleware; the verdict is in res.locals.agentag
`}</Code>
              <Table
                head={['Check', 'Passes when']}
                rows={[
                  ['Agent key', 'The wallet signature recovers the ENS address'],
                  ['Post-quantum key', 'The ML-DSA signature verifies against the key ENS commits to'],
                  ['Name', 'The subname resolves to a wallet'],
                  ['Owner', 'The parent name vouches for the same owner as the mandate'],
                  ['Mandate', 'Not revoked and not expired'],
                  ['Scope', 'The merchant host is on the list'],
                  ['Budget', 'This payment fits in what is left of the cap'],
                  ['Post-quantum record', <span key="q">The name publishes <M>agent-pq-key</M></span>],
                  ['Record', 'Fewer than two distinct trusted reporters'],
                  ['Trust (when on)', 'Established owner, or a new owner within its daily starter limit'],
                  ['ERC-8004 (optional)', 'The registry entry and the ENSIP-25 record point at each other'],
                  ['ENSIP-28 (optional)', 'The Hedera account it pays from signed its consent on ENS'],
                ]}
              />
            </Section>

            <Section id="api" title="Verify API">
              <p>The site runs the same check for anyone. Responses are cached for 20 seconds and limited to 30 lookups a minute per address.</p>
              <Code>{`
GET /api/verify?name=shop.melis.eth&host=market.example&amount=100000

{
  "verdict": {
    "name": "shop.melis.eth",
    "address": "0x9F36…818e",
    "pq": "ml-dsa-65:5b98bdec…0375",
    "mandate": { "cap": "5000000000", "scope": ["market.example"], "expiry": 1797084162 },
    "checks": [{ "id": "quantum", "ok": true, "label": "Publishes a post-quantum signing key" }, …],
    "allowed": true
  }
}
`}</Code>
            </Section>

            <Section id="records" title="ENS records">
              <Table
                head={['Record', 'On', 'Value']}
                rows={[
                  [<M key="1">addr</M>, 'agent', 'Agent wallet, also its Hedera account key'],
                  [<M key="2">agent-owner</M>, 'parent', 'Passkey owner id that speaks for the name'],
                  [<M key="3">agent-pq-key</M>, 'agent', <span key="v"><M>ml-dsa-65:</M> and the SHA3-256 of the public key</span>],
                  [<M key="4">agent-context</M>, 'agent', 'What the agent does, in a sentence'],
                  [<M key="5">agent-endpoint[web]</M>, 'agent', 'Where the agent can be reached'],
                  [<M key="6">agent-registration[…][id]</M>, 'agent', 'ENSIP-25 link to an ERC-8004 identity'],
                  [<M key="7">agent-erc8004-id</M>, 'agent', 'Which ERC-8004 entry to check'],
                  [<M key="8">payment-preference</M>, 'agent (data)', 'ENSIP-31: ERC-7930 assets it prefers, HBAR on Hedera testnet'],
                  [<M key="9">accounts[296]</M>, 'agent (data)', 'ENSIP-28: accounts it operates, each with an EIP-712 consent'],
                  [<M key="10">agent-status</M>, 'agent', 'Written by the agent itself, by a resolver role its owner delegated'],
                ]}
              />
            </Section>

            <Section id="deployments" title="Deployments">
              <Table
                head={['Contract', 'Network', 'Address']}
                rows={[
                  ['AgentMandate', 'Sepolia', <M key="a">0x97920f091840a0a9aa57e7e86c7a5fe6f82dc506</M>],
                  ['UniversalResolverV2', 'Sepolia', <M key="b">0x5d25c1d6acbb71b7a28aa7899618a3412a8303e3</M>],
                  ['ETHRegistrar (ENSv2)', 'Sepolia', <M key="c">0xabe76f6c8dfced81aa5a2bb8034202a7136b94ca</M>],
                  ['ERC-8004 IdentityRegistry', 'Sepolia, Hedera', <M key="d">0x8004A818BFB912233c491871b3d84c89A494BD9e</M>],
                  ['HCS topic', 'Hedera testnet', <M key="e">0.0.11746387</M>],
                  ['shop.agentag.eth resolver', 'Sepolia', <M key="f">0xf0C9EEde7aFE3Edb313b92255fb280Bb10dda6d9</M>],
                  ['MLDSAVerifier (v2, ML-DSA-87)', 'Base Sepolia', <M key="g">0x4974927d9f01364aa83cdf3efd4c86f490d0acfa</M>],
                  ['OwnerRegistry (v2)', 'Base Sepolia', <M key="h">0xce9301f523394d4e99b8a3afd1ed4162484534dd</M>],
                  ['MandateVault (v2)', 'Base Sepolia', <M key="i">0xd3bc904a18dd162373f3bfc2a254cd55ec105190</M>],
                  ['MLDSAVerifier (v2, ML-DSA-87)', 'Avalanche Fuji', <M key="j">0x0ca4742a35d95fe25de464af5bab4d35cde3bc7c</M>],
                  ['OwnerRegistry (v2)', 'Avalanche Fuji', <M key="k">0x07b3bc6254b9423f1a8198b92eebfc533da15b79</M>],
                  ['MandateVault (v2)', 'Avalanche Fuji', <M key="l">0xa4cc39ecdccb91e414a174fd8e0ddcf2aca4f60e</M>],
                ]}
              />
            </Section>
          </article>
        </div>
      </main>
      <Footer />
    </>
  )
}
