'use client'

import { useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { Button } from '@/components/Button'
import { ChainPicker, useMerchantChains } from '@/components/ChainPicker'
import { MERCHANT_URL } from '@/components/PayDemo'
import { Aside, Checks, Field, post, Step, StatusLine, type CheckRow, type Status } from '@/components/Flow'

type Start = { id: string; owner: string; ownerId: string; agent: string; agentId: string; bond: string; enrollTx: string; issueTx: string }
type Pay = { status: number; paid: boolean; tx: string | null; error?: string; checks: CheckRow[] | null }
type Report = { reports: string[]; status: string; banAt: number; challengeWindow: number }
type Final = { tx: string; status: string; slashed: string; claimTx: string | null }
type Fresh = { agentId: string; refused: string | null }
type NewOwner = { ownerId: string; tx: string; bond: string; tier: number; dailyLimit: string }

const STEPS = ['A bonded owner and its agent', 'The agent pays through a tab', 'Two merchants report the owner', 'No appeal: banned, bond slashed', 'The agent is refused', 'A new agent, same owner', 'Starting over costs a new bond']
const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`

// like post, but a 425 means "the challenge window is still open": wait and ask again
async function postUntil<T>(path: string, onWait: (s: number) => void): Promise<T> {
  for (;;) {
    const res = await fetch(`${MERCHANT_URL}${path}`, { method: 'POST' })
    const data = await res.json().catch(() => ({}))
    if (res.status === 425) {
      for (let s = Number(data.retryAfter ?? 10); s > 0; s--) {
        onWait(s)
        await new Promise((r) => setTimeout(r, 1000))
      }
      continue
    }
    if (!res.ok) throw new Error(data.error ?? `server answered ${res.status}`)
    return data as T
  }
}

export default function LabV2() {
  const root = useRef<HTMLDivElement>(null)
  const { chains, chain, pick } = useMerchantChains()
  const [start, setStart] = useState<Start | null>(null)
  const [pay, setPay] = useState<Pay | null>(null)
  const [rep, setRep] = useState<Report | null>(null)
  const [fin, setFin] = useState<Final | null>(null)
  const [retry, setRetry] = useState<Pay | null>(null)
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const [owner2, setOwner2] = useState<NewOwner | null>(null)
  const [status, setStatus] = useState<Record<number, Status>>({})
  const [auto, setAuto] = useState(false)
  const done = [start, pay, rep, fin, retry, fresh, owner2].filter(Boolean).length

  useGSAP(() => gsap.from('[data-step]', { opacity: 0, y: 30, duration: 0.8, ease: 'expo.out', stagger: 0.1, clearProps: 'opacity,transform' }), { scope: root })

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
      run(1, 'Registering two ML-DSA-87 keys, bonding the owner, funding the agent and writing ENS. About a minute.', () => post<Start>(MERCHANT_URL, '/v2/lab/start', { chain: chain.chainId }), (r) => {
        setStart(r)
        return { kind: 'done', text: `${r.owner} posted a ${r.bond} ${chain.symbol} bond; ${r.agent} has a mandate in the vault.`, links: [{ label: 'Bond', href: r.enrollTx }, { label: 'Mandate', href: r.issueTx }] }
      }),
    pay: (s: Start) =>
      run(2, 'Opening a tab in the vault and paying with a voucher from the agent\'s session key…', () => post<Pay>(MERCHANT_URL, `/v2/lab/${s.id}/pay`), (r) => {
        setPay(r)
        return r.paid ? { kind: 'done', text: 'Every check passed. The vault locked the tab; the voucher paid for the call.', links: r.tx ? [{ label: 'Tab opened', href: r.tx }] : [] } : { kind: 'error', text: r.error ?? `Merchant answered ${r.status}` }
      }),
    report: (s: Start) =>
      run(3, 'Two approved, bonded merchants sign reports with their ML-DSA-87 keys…', () => post<Report>(MERCHANT_URL, `/v2/lab/${s.id}/report`), (r) => {
        setRep(r)
        return { kind: 'done', text: `${r.status}: the owner has ${r.challengeWindow} seconds to appeal.`, links: r.reports.map((tx, i) => ({ label: `Report ${i + 1}`, href: tx })) }
      }),
    finalize: (s: Start) =>
      run(4, 'Waiting for the challenge window…', () => postUntil<Final>(`/v2/lab/${s.id}/finalize`, (left) => set(4, { kind: 'busy', text: `No appeal yet. The ban can be made final in ${left}s.` })), (r) => {
        setFin(r)
        return { kind: 'done', text: `${r.status}. ${r.slashed} ${chain.symbol} of bond went to the two reporters.`, links: [{ label: 'Ban and slash', href: r.tx }, ...(r.claimTx ? [{ label: 'Reporters paid', href: r.claimTx }] : [])] }
      }),
    retry: (s: Start) =>
      run(5, 'The same agent tries to pay again…', () => post<Pay>(MERCHANT_URL, `/v2/lab/${s.id}/retry`), (r) => {
        setRetry(r)
        return r.status === 403 ? { kind: 'done', text: 'Refused before any money moved.' } : { kind: 'error', text: `Merchant answered ${r.status}` }
      }),
    fresh: (s: Start) =>
      run(6, 'The owner registers a brand-new agent key and asks the vault for a mandate…', () => post<Fresh>(MERCHANT_URL, `/v2/lab/${s.id}/fresh`), (r) => {
        setFresh(r)
        return r.refused ? { kind: 'done', text: `The vault refuses: ${r.refused}. A banned owner can't fund any agent.` } : { kind: 'error', text: 'The vault accepted it' }
      }),
    newOwner: (s: Start) =>
      run(7, 'A brand-new owner key enrolls…', () => post<NewOwner>(MERCHANT_URL, `/v2/lab/${s.id}/newOwner`), (r) => {
        setOwner2(r)
        return { kind: 'done', text: `It works, but it costs a new ${r.bond} ${chain.symbol} bond and starts at tier ${r.tier}: ${r.dailyLimit} ${chain.symbol} a day.`, links: [{ label: 'New bond', href: r.tx }] }
      }),
  }

  async function runAll() {
    setAuto(true)
    const s = start ?? (await steps.start())
    if (s) {
      for (const k of ['pay', 'report', 'finalize', 'retry', 'fresh', 'newOwner'] as const) {
        const already = { pay, report: rep, finalize: fin, retry, fresh, newOwner: owner2 }[k]
        if (already) continue
        if (!(await steps[k](s))) break
      }
    }
    setAuto(false)
  }

  const busy = auto || Object.values(status).some((s) => s.kind === 'busy')
  const btn = (n: number, label: string, fn: () => void) => (
    <Button className="mt-5" busy={status[n]?.kind === 'busy'} disabled={busy} onClick={fn}>
      {label}
    </Button>
  )
  return (
    <main ref={root} className="grid gap-3 px-3 pb-24 pt-20 sm:px-4 lg:grid-cols-[1fr_1.25fr]">
      <Aside
        title="Bond, ban, slash."
        sub="v2, enforced on-chain."
        intro={`The v2 lab. The owner posts a bond, its agent pays from a vault that enforces the mandate, two approved merchants report it, and after a two-minute challenge window the bond is slashed to them. Bonds and payments are in USDC. ML-DSA-87 signs everything that carries authority; a limited session key signs the payments. Real transactions on ${chain.name} and ENS on Sepolia, about four minutes.`}
        items={STEPS}
        active={done}
      />
      <div className="space-y-3">
        <section data-step className="px flex flex-wrap items-center justify-between gap-4 bg-deep p-6 sm:px-10">
          <ChainPicker chains={chains} chain={chain} pick={pick} disabled={busy || !!start} />
          <p className="text-sm text-ink-2">Each run makes a fresh owner. The two-minute wait is the owner&apos;s chance to appeal.</p>
          <Button onClick={runAll} busy={auto} disabled={busy || !!owner2}>
            {owner2 ? 'Done' : start ? 'Run the rest' : 'Run it all'}
          </Button>
        </section>

        <Step n={1} title={STEPS[0]} done={!!start}>
          <p className="text-sm text-ink-2">A new owner with an ML-DSA-87 key posts a bond in the OwnerRegistry. Its agent gets a funded mandate in the MandateVault: a cap, an expiry and one merchant.</p>
          {start ? (
            <>
              <Field label="Owner" value={start.owner} />
              <Field label="Owner key id" value={short(start.ownerId)} />
              <Field label="Agent" value={start.agent} />
            </>
          ) : (
            btn(1, 'Bond a rogue owner', () => steps.start())
          )}
          <StatusLine status={status[1] ?? { kind: 'idle' }} />
        </Step>

        <Step n={2} title={STEPS[1]} locked={!start} done={!!pay?.paid}>
          <p className="text-sm text-ink-2">One on-chain signature opens a tab; each call is then paid with an off-chain voucher. The vault checked the mandate, the cap and the owner&apos;s daily trust limit before locking the money.</p>
          {!pay && start && btn(2, 'Pay the merchant', () => steps.pay(start))}
          {pay?.checks && <Checks checks={pay.checks} />}
          <StatusLine status={status[2] ?? { kind: 'idle' }} />
        </Step>

        <Step n={3} title={STEPS[2]} locked={!pay} done={!!rep}>
          <p className="text-sm text-ink-2">Only merchants the governor approved, each with a bond of its own, can report. Two distinct reports start a challenge window instead of banning at once.</p>
          {!rep && pay && start && btn(3, 'Report it twice', () => steps.report(start))}
          <StatusLine status={status[3] ?? { kind: 'idle' }} />
        </Step>

        <Step n={4} title={STEPS[3]} locked={!rep} done={!!fin}>
          <p className="text-sm text-ink-2">An owner who appeals in time goes to the governor; a report overturned on appeal costs each reporter part of its bond. Mallory doesn&apos;t appeal, so anyone may finalize the ban.</p>
          {!fin && rep && start && btn(4, 'Wait and finalize', () => steps.finalize(start))}
          <StatusLine status={status[4] ?? { kind: 'idle' }} />
        </Step>

        <Step n={5} title={STEPS[4]} locked={!fin} done={retry?.status === 403}>
          <p className="text-sm text-ink-2">The owner is banned in the registry, so the merchant refuses before the paywall, and the vault would refuse a new tab anyway.</p>
          {!retry && fin && start && btn(5, 'Try to pay again', () => steps.retry(start))}
          {retry?.checks && <Checks checks={retry.checks} focus={['owner']} />}
          <StatusLine status={status[5] ?? { kind: 'idle' }} />
        </Step>

        <Step n={6} title={STEPS[5]} locked={!retry} done={!!fresh?.refused}>
          <p className="text-sm text-ink-2">The v1 escape was a fresh wallet. In v2 the vault won&apos;t issue a mandate for any agent of a banned owner.</p>
          {!fresh && retry && start && btn(6, 'Try with a new agent', () => steps.fresh(start))}
          {fresh && <Field label="New agent key id" value={short(fresh.agentId)} />}
          <StatusLine status={status[6] ?? { kind: 'idle' }} />
        </Step>

        <Step n={7} title={STEPS[6]} locked={!fresh} done={!!owner2}>
          <p className="text-sm text-ink-2">The last way out is a whole new owner. It has to post a new bond and starts with no history, at the lowest daily limit.</p>
          {!owner2 && fresh && start && btn(7, 'Start over as a new owner', () => steps.newOwner(start))}
          {owner2 && <Field label="New owner key id" value={short(owner2.ownerId)} />}
          <StatusLine status={status[7] ?? { kind: 'idle' }} />
        </Step>
      </div>
    </main>
  )
}
