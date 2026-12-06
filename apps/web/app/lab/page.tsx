'use client'

import { useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { Button } from '@/components/Button'
import { MERCHANT_URL } from '@/components/PayDemo'
import { Aside, Checks, Field, hashscan, post, Step, StatusLine, type CheckRow, type Status } from '@/components/Flow'

type Start = { id: string; owner: string; agent: string; hedera: string }
type Pay = { status: number; paid: boolean; tx: string | null; checks: CheckRow[] | null }
type Report = { reports: string[]; banned: boolean; reporters: number }
type Fresh = Pay & { agent: string; wallet: string }

const STEPS = ['A rogue owner and its agent', 'The agent pays', 'Two merchants report the owner', 'The agent is refused', 'A brand-new wallet, same owner']

export default function Lab() {
  const root = useRef<HTMLDivElement>(null)
  const [start, setStart] = useState<Start | null>(null)
  const [pay, setPay] = useState<Pay | null>(null)
  const [rep, setRep] = useState<Report | null>(null)
  const [retry, setRetry] = useState<Pay | null>(null)
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const [status, setStatus] = useState<Record<number, Status>>({})
  const [auto, setAuto] = useState(false)
  const done = [start, pay, rep, retry, fresh].filter(Boolean).length

  useGSAP(() => gsap.from('[data-step]', { opacity: 0, y: 30, duration: 0.8, ease: 'expo.out', stagger: 0.12, clearProps: 'opacity,transform' }), { scope: root })

  const set = (n: number, s: Status) => setStatus((p) => ({ ...p, [n]: s }))
  async function run<T>(n: number, busy: string, fn: () => Promise<T>, ok: (r: T) => Status): Promise<T | null> {
    set(n, { kind: 'busy', text: busy })
    try {
      const r = await fn()
      set(n, ok(r))
      return r
    } catch (e) {
      set(n, { kind: 'error', text: (e as Error).message })
      return null
    }
  }

  const steps = {
    start: () =>
      run(1, 'Registering an owner name, an agent name and a mandate on Sepolia, and a Hedera account. About a minute.', () => post<Start>(MERCHANT_URL, '/lab/start'), (r) => {
        setStart(r)
        return { kind: 'done', text: `${r.owner} vouches for ${r.agent}.`, links: [{ label: 'Check it', href: `/agent/${r.agent}` }] }
      }),
    pay: (s: Start) =>
      run(2, 'Paying 0.001 HBAR over x402 with both signatures…', () => post<Pay>(MERCHANT_URL, `/lab/${s.id}/pay`), (r) => {
        setPay(r)
        return r.paid ? { kind: 'done', text: 'Every check passed. Paid and settled on Hedera.', links: r.tx ? [{ label: 'HashScan', href: hashscan(r.tx) }] : [] } : { kind: 'error', text: `Merchant answered ${r.status}` }
      }),
    report: (s: Start) =>
      run(3, 'Two trusted merchants submit reports to the HCS topic, then the mirror node catches up…', () => post<Report>(MERCHANT_URL, `/lab/${s.id}/report`), (r) => {
        setRep(r)
        return { kind: 'done', text: r.banned ? `${r.reporters} trusted reporters. The owner is banned.` : 'Reports landed; the mirror node has not shown them yet.', links: r.reports.map((tx, i) => ({ label: `Report ${i + 1}`, href: hashscan(tx) })) }
      }),
    retry: (s: Start) =>
      run(4, 'The same agent tries to pay again…', () => post<Pay>(MERCHANT_URL, `/lab/${s.id}/retry`), (r) => {
        setRetry(r)
        return r.status === 403 ? { kind: 'done', text: 'Refused before any money moved.' } : { kind: 'error', text: `Merchant answered ${r.status}` }
      }),
    fresh: (s: Start) =>
      run(5, 'The owner spins up a brand-new wallet and agent name, then pays…', () => post<Fresh>(MERCHANT_URL, `/lab/${s.id}/fresh`), (r) => {
        setFresh(r)
        return r.status === 403 ? { kind: 'done', text: 'A wallet nobody has seen before, refused on arrival.', links: [{ label: 'Check it', href: `/agent/${r.agent}` }] } : { kind: 'error', text: `Merchant answered ${r.status}` }
      }),
  }

  async function runAll() {
    setAuto(true)
    const s = start ?? (await steps.start())
    if (s) {
      for (const k of ['pay', 'report', 'retry', 'fresh'] as const) {
        const already = { pay, report: rep, retry, fresh }[k]
        if (already) continue
        if (!(await steps[k](s))) break
      }
    }
    setAuto(false)
  }

  const busy = auto || Object.values(status).some((s) => s.kind === 'busy')
  return (
    <main ref={root} className="grid gap-3 px-3 pb-24 pt-20 sm:px-4 lg:grid-cols-[1fr_1.25fr]">
      <Aside
        title="Ban the owner."
        sub="Not the wallet."
        intro="Run it live. A rogue owner gets an agent, it pays, two merchants report the owner, and a wallet made after the ban is refused on sight. Real transactions on Sepolia and Hedera testnet."
        items={STEPS}
        active={done}
      />
      <div className="space-y-3">
        <section data-step className="px flex flex-wrap items-center justify-between gap-4 bg-deep p-6 sm:px-10">
          <p className="text-sm text-ink-2">Each run makes a fresh owner, so you can watch the whole story from scratch.</p>
          <Button onClick={runAll} busy={auto} disabled={busy || !!fresh}>
            {fresh ? 'Done' : start ? 'Run the rest' : 'Run it all'}
          </Button>
        </section>

        <Step n={1} title="A rogue owner and its agent" done={!!start}>
          <p className="text-sm text-ink-2">A new passkey owner gets mallory-….agentag.eth, an agent name under it, and a small mandate to pay this merchant.</p>
          {start ? (
            <>
              <Field label="Owner name" value={start.owner} />
              <Field label="Agent" value={start.agent} href={`/agent/${start.agent}`} />
            </>
          ) : (
            <Button className="mt-5" busy={status[1]?.kind === 'busy'} disabled={busy} onClick={() => steps.start()}>
              Create the rogue owner
            </Button>
          )}
          <StatusLine status={status[1] ?? { kind: 'idle' }} />
        </Step>

        <Step n={2} title="The agent pays" locked={!start} done={!!pay?.paid}>
          <p className="text-sm text-ink-2">So far it looks like any honest agent: name, owner, mandate and signatures all check out.</p>
          {!pay && start && (
            <Button className="mt-5" busy={status[2]?.kind === 'busy'} disabled={busy} onClick={() => steps.pay(start)}>
              Pay the merchant
            </Button>
          )}
          {pay?.checks && <Checks checks={pay.checks} />}
          <StatusLine status={status[2] ?? { kind: 'idle' }} />
        </Step>

        <Step n={3} title="Two merchants report the owner" locked={!pay} done={!!rep?.banned}>
          <p className="text-sm text-ink-2">Reports go on Hedera against the owner, not the wallet. Only trusted merchant accounts count; two distinct ones ban the owner.</p>
          {!rep && pay && start && (
            <Button className="mt-5" busy={status[3]?.kind === 'busy'} disabled={busy} onClick={() => steps.report(start)}>
              Report it twice
            </Button>
          )}
          <StatusLine status={status[3] ?? { kind: 'idle' }} />
        </Step>

        <Step n={4} title="The agent is refused" locked={!rep} done={retry?.status === 403}>
          <p className="text-sm text-ink-2">The merchant checks the owner record before the x402 paywall, so nothing is charged.</p>
          {!retry && rep && start && (
            <Button className="mt-5" busy={status[4]?.kind === 'busy'} disabled={busy} onClick={() => steps.retry(start)}>
              Try to pay again
            </Button>
          )}
          {retry?.checks && <Checks checks={retry.checks} focus={['record']} />}
          <StatusLine status={status[4] ?? { kind: 'idle' }} />
        </Step>

        <Step n={5} title="A brand-new wallet, same owner" locked={!retry} done={fresh?.status === 403}>
          <p className="text-sm text-ink-2">The usual escape: a fresh wallet with no history. Its mandate is signed by the same passkey, so the ban follows it.</p>
          {!fresh && retry && start && (
            <Button className="mt-5" busy={status[5]?.kind === 'busy'} disabled={busy} onClick={() => steps.fresh(start)}>
              Try with a new wallet
            </Button>
          )}
          {fresh && <Field label="New wallet" value={fresh.wallet} />}
          {fresh?.checks && <Checks checks={fresh.checks} focus={['record']} />}
          <StatusLine status={status[5] ?? { kind: 'idle' }} />
        </Step>
      </div>
    </main>
  )
}
