'use client'

import { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { bytesToHex, formatUnits, type Hex } from 'viem'
import { Button } from '@/components/Button'
import { ChainPicker, useMerchantChains } from '@/components/ChainPicker'
import { MERCHANT_URL } from '@/components/PayDemo'
import { Aside, Checks, Field, Input, post, Step, StatusLine, type CheckRow, type Status } from '@/components/Flow'
import { deriveOwnerKey, PrfUnsupported, WrongPasskey } from '@/lib/owner-key'
import { createPasskey, loadPasskey, type Passkey } from '@/lib/passkey'

type Started = { symbol: string; decimals: number; name: string; ownerId: Hex; agentId: Hex; bond: string; cap: string; expiry: string; enrollDigest: Hex; issueDigest: Hex }
type Signed = { enrollTx: string; issueTx: string }
type Pay = { status: number; paid: boolean; receipt: { openTx?: string; transaction?: string } | null; error?: string; checks: CheckRow[] | null }
type OwnerKey = Awaited<ReturnType<typeof deriveOwnerKey>>

const SAVED = 'agentag.v2.usdc' // agents saved under the old key live in contracts no longer used
const STEPS = ['Passkey and its ML-DSA-87 key', 'Your agent and its vault', 'Bond and mandate, signed on this device', 'Your agent pays', 'You revoke it']
const coin = (amount: string, a: { symbol: string; decimals: number }) => `${formatUnits(BigInt(amount), a.decimals)} ${a.symbol}`

export default function CreateV2() {
  const root = useRef<HTMLDivElement>(null)
  const owner = useRef<OwnerKey | null>(null) // the signing key lives only in this page's memory
  const { chains, chain, pick } = useMerchantChains()
  const [ready, setReady] = useState(false)
  const [passkey, setPasskey] = useState<Passkey | null>(null)
  const [ownerId, setOwnerId] = useState<Hex | null>(null)
  const [label, setLabel] = useState('')
  const [made, setMade] = useState<Started | null>(null)
  const [signed, setSigned] = useState<Signed | null>(null)
  const [pay, setPay] = useState<Pay | null>(null)
  const [revoked, setRevoked] = useState<string | null>(null)
  const [after, setAfter] = useState<Pay | null>(null)
  const [status, setStatus] = useState<Record<number, Status>>({})
  const set = (n: number, s: Status) => setStatus((p) => ({ ...p, [n]: s }))

  useEffect(() => {
    setPasskey(loadPasskey())
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) ?? 'null')
      if (saved) {
        setMade(saved.made)
        setSigned(saved.signed)
        setRevoked(saved.revoked)
        setOwnerId(saved.made?.ownerId ?? null)
      }
    } catch {}
    setReady(true)
  }, [])
  useEffect(() => {
    if (ready && made) localStorage.setItem(SAVED, JSON.stringify({ made, signed, revoked }))
  }, [ready, made, signed, revoked])

  useGSAP(() => {
    if (ready) gsap.from('[data-step]', { opacity: 0, y: 30, duration: 0.8, ease: 'expo.out', stagger: 0.12, clearProps: 'opacity,transform' })
  }, { scope: root, dependencies: [ready] })

  const valid = /^[a-z0-9][a-z0-9-]{2,19}$/.test(label) && !label.endsWith('-')
  const done = [ownerId, made, signed, pay?.paid, revoked].filter(Boolean).length
  const busy = Object.values(status).some((s) => s.kind === 'busy')

  // the owner key comes back from the passkey's PRF output whenever it is needed again
  async function ownerKey(expected?: Hex) {
    if (owner.current && (!expected || owner.current.ownerId === expected)) return owner.current
    const pk = passkey ?? loadPasskey()
    if (!pk) throw new Error('No passkey on this device yet')
    owner.current = await deriveOwnerKey(pk, expected)
    return owner.current
  }
  const explain = (e: unknown) => (e instanceof PrfUnsupported || e instanceof WrongPasskey ? e.message : (e as Error).message)

  async function makeKey() {
    set(1, { kind: 'busy', text: 'Create a passkey, then unlock it once more so it can derive your post-quantum key…' })
    try {
      const pk = await createPasskey(label || 'agentag v2 owner')
      setPasskey(pk)
      owner.current = null
      const k = await ownerKey()
      setOwnerId(k.ownerId)
      set(1, { kind: 'done', text: 'Your passkey derived an ML-DSA-87 owner key. Its secret half never leaves this page.' })
    } catch (e) {
      set(1, { kind: 'error', text: explain(e) })
    }
  }

  async function start() {
    set(2, { kind: 'busy', text: 'Registering your key and your agent\'s key on-chain, funding the vault and writing ENS. About a minute.' })
    try {
      const k = await ownerKey(ownerId ?? undefined)
      const r = await post<Started>(MERCHANT_URL, '/v2/create/start', { label, publicKey: bytesToHex(k.publicKey), chain: chain.chainId })
      setMade(r)
      set(2, { kind: 'done', text: `${r.name} is ready. Its cap: ${coin(r.cap, r)}, for one merchant, a week.` })
    } catch (e) {
      set(2, { kind: 'error', text: explain(e) })
    }
  }

  async function sign() {
    set(3, { kind: 'busy', text: 'Signing your bond and your agent\'s mandate with ML-DSA-87, on this device…' })
    try {
      const k = await ownerKey(made!.ownerId)
      const r = await post<Signed>(MERCHANT_URL, '/v2/create/sign', { name: made!.name, enrollSig: bytesToHex(k.sign(made!.enrollDigest)), issueSig: bytesToHex(k.sign(made!.issueDigest)) })
      setSigned(r)
      set(3, { kind: 'done', text: `You're bonded (${coin(made!.bond, made!)}, sponsored on testnet) and the vault holds your mandate.`, links: [{ label: 'Bond', href: r.enrollTx }, { label: 'Mandate', href: r.issueTx }] })
    } catch (e) {
      set(3, { kind: 'error', text: explain(e) })
    }
  }

  async function payNow(n: number, keep: (p: Pay) => void) {
    set(n, { kind: 'busy', text: 'Your agent signs the request with ML-DSA-87 and pays with a USDC voucher…' })
    try {
      const r = await post<Pay>(MERCHANT_URL, '/v2/create/pay', { name: made!.name })
      keep(r)
      const tx = r.receipt?.openTx
      set(n, r.paid ? { kind: 'done', text: 'Paid. The vault checked the mandate before locking the tab.', links: tx ? [{ label: 'Tab opened', href: tx }] : [] } : { kind: 'done', text: `Refused before any money moved${r.error ? `: ${r.error}` : ''}.` })
    } catch (e) {
      set(n, { kind: 'error', text: (e as Error).message })
    }
  }

  async function revoke() {
    set(5, { kind: 'busy', text: 'Signing the revocation with your passkey-derived key…' })
    try {
      const k = await ownerKey(made!.ownerId)
      const st = await fetch(`${MERCHANT_URL}/v2/create/status?name=${made!.name}`).then((r) => r.json())
      const r = await post<{ revokeTx: string }>(MERCHANT_URL, '/v2/create/revoke', { name: made!.name, revokeSig: bytesToHex(k.sign(st.revokeDigest)) })
      setRevoked(r.revokeTx)
      set(5, { kind: 'done', text: 'Revoked in the vault. Try paying now.', links: [{ label: 'Revocation', href: r.revokeTx }] })
    } catch (e) {
      set(5, { kind: 'error', text: explain(e) })
    }
  }

  function reset() {
    localStorage.removeItem(SAVED)
    owner.current = null
    setMade(null)
    setSigned(null)
    setPay(null)
    setRevoked(null)
    setAfter(null)
    setOwnerId(null)
    setStatus({})
  }

  if (!ready) return <main className="min-h-screen" />
  return (
    <main ref={root} className="grid gap-3 px-3 pb-24 pt-20 sm:px-4 lg:grid-cols-[1fr_1.25fr]">
      <Aside
        title="Own an agent."
        sub="Post-quantum, from a passkey."
        intro="v2: your passkey's PRF output derives an ML-DSA-87 key in this page. That key bonds you, signs your agent's mandate and revokes it. The vault that holds your agent's money enforces the mandate on-chain. Testnet funds are sponsored."
        items={STEPS}
        active={done}
      />
      <div className="space-y-3">
        <Step n={1} title={STEPS[0]} done={!!ownerId}>
          <p className="text-sm text-ink-2">Needs a passkey provider with the WebAuthn PRF extension: iCloud Keychain, Google Password Manager or a recent security key.</p>
          {ownerId ? (
            <Field label="Owner key id" value={`${ownerId.slice(0, 12)}…${ownerId.slice(-8)}`} />
          ) : (
            <>
              <div className="mt-5">
                <Input value={label} onChange={(v) => setLabel(v.toLowerCase())} placeholder="yourname" mono suffix=".agentag.eth" />
              </div>
              <Button className="mt-4" busy={status[1]?.kind === 'busy'} disabled={busy || !valid} onClick={makeKey}>
                Create a passkey
              </Button>
            </>
          )}
          <StatusLine status={status[1] ?? { kind: 'idle' }} />
        </Step>

        <Step n={2} title={STEPS[1]} locked={!ownerId} done={!!made}>
          <p className="text-sm text-ink-2">You get {label || 'yourname'}.agentag.eth with agent.{label || 'yourname'}.agentag.eth under it, pointing at the vault and your agent&apos;s ML-DSA-87 key.</p>
          {made ? <Field label="Agent" value={made.name} href={`${MERCHANT_URL}/v2/verify?name=${made.name}`} /> : ownerId && (
            <>
              {!label && (
                <div className="mt-5">
                  <Input value={label} onChange={(v) => setLabel(v.toLowerCase())} placeholder="yourname" mono suffix=".agentag.eth" />
                </div>
              )}
              {chains.length > 1 && (
                <div className="mt-5">
                  <ChainPicker chains={chains} chain={chain} pick={pick} disabled={busy} />
                </div>
              )}
              <Button className="mt-5" busy={status[2]?.kind === 'busy'} disabled={busy || !valid} onClick={start}>
                Set up my agent
              </Button>
            </>
          )}
          <StatusLine status={status[2] ?? { kind: 'idle' }} />
        </Step>

        <Step n={3} title={STEPS[2]} locked={!made} done={!!signed}>
          <p className="text-sm text-ink-2">Two ML-DSA-87 signatures from your key: one to enroll with a bond, one for the mandate. The merchant only relays them and pays the gas.</p>
          {!signed && made && (
            <Button className="mt-5" busy={status[3]?.kind === 'busy'} disabled={busy} onClick={sign}>
              Sign bond and mandate
            </Button>
          )}
          <StatusLine status={status[3] ?? { kind: 'idle' }} />
        </Step>

        <Step n={4} title={STEPS[3]} locked={!signed} done={!!pay?.paid}>
          <p className="text-sm text-ink-2">The merchant runs verifyAgentV2, checks the request signature, and the vault opens a tab inside your mandate.</p>
          {signed && !revoked && (
            <Button className="mt-5" busy={status[4]?.kind === 'busy'} disabled={busy} onClick={() => payNow(4, setPay)}>
              {pay ? 'Pay again' : 'Make my agent pay'}
            </Button>
          )}
          {pay?.checks && <Checks checks={pay.checks} />}
          <StatusLine status={status[4] ?? { kind: 'idle' }} />
        </Step>

        <Step n={5} title={STEPS[4]} locked={!pay?.paid} done={after?.status === 403}>
          <p className="text-sm text-ink-2">Revoking is one more signature from your key. The vault stops every new payment at once.</p>
          {pay?.paid && !revoked && (
            <Button className="mt-5" busy={status[5]?.kind === 'busy'} disabled={busy} onClick={revoke}>
              Revoke the mandate
            </Button>
          )}
          {revoked && (
            <Button className="mt-5" busy={status[6]?.kind === 'busy'} disabled={busy} onClick={() => payNow(6, setAfter)}>
              Try to pay anyway
            </Button>
          )}
          {after?.checks && <Checks checks={after.checks} focus={['mandate']} />}
          <StatusLine status={status[5] ?? { kind: 'idle' }} />
          <StatusLine status={status[6] ?? { kind: 'idle' }} />
        </Step>

        {made && (
          <section className="px flex justify-end bg-deep p-4">
            <button className="hud text-pastel hover:text-white" onClick={reset}>
              Start over
            </button>
          </section>
        )}
      </div>
    </main>
  )
}
