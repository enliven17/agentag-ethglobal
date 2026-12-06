'use client'

import { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import type { Hex } from 'viem'
import { Button } from '@/components/Button'
import { MERCHANT_URL } from '@/components/PayDemo'
import { Aside, Checks, etherscan, Field, hashscan, Input, post, Step, StatusLine, type CheckRow, type Status } from '@/components/Flow'
import { createPasskey, forgetPasskey, loadPasskey, signDigest, type Passkey } from '@/lib/passkey'

type Made = { name: string; ownerName: string; ownerId: string; wallet: string; hedera: string; mandate: { cap: string; expiry: string; scope: string }; digest: Hex }
type Pay = { status: number; paid: boolean; tx: string | null; checks?: CheckRow[] }

const SAVED = 'agentag.made'
const PARENT = 'agentag.eth'
const STEPS = ['Passkey on this device', 'Your name and agent on ENS', 'Mandate signed by your passkey', 'Your agent pays', 'You can cut it off']

export default function Create() {
  const root = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [key, setKey] = useState<Passkey | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const [mandated, setMandated] = useState(false)
  const [revoked, setRevoked] = useState(false)
  const [lastPay, setLastPay] = useState<Pay | null>(null)
  const [label, setLabel] = useState('')
  const [who, setWho] = useState('')
  const [status, setStatus] = useState<Record<number, Status>>({})
  const set = (n: number, s: Status) => setStatus((p) => ({ ...p, [n]: s }))

  // pick up where this browser left off
  useEffect(() => {
    setKey(loadPasskey())
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) ?? 'null')
      if (saved) {
        setMade(saved.made)
        setMandated(!!saved.mandated)
        setRevoked(!!saved.revoked)
      }
    } catch {}
    setReady(true)
  }, [])
  useEffect(() => {
    if (ready && made) localStorage.setItem(SAVED, JSON.stringify({ made, mandated, revoked }))
  }, [ready, made, mandated, revoked])

  useGSAP(() => {
    if (ready) gsap.from('[data-step]', { opacity: 0, y: 30, duration: 0.8, ease: 'expo.out', stagger: 0.12, clearProps: 'opacity,transform' })
  }, { scope: root, dependencies: [ready] })

  const valid = /^[a-z0-9][a-z0-9-]{2,19}$/.test(label) && !label.endsWith('-')
  const done = [key, made, mandated, lastPay?.paid, revoked].filter(Boolean).length

  async function sign(action: 'issue' | 'revoke') {
    const { digest } = action === 'issue' && made ? { digest: made.digest } : await post<{ digest: Hex }>(MERCHANT_URL, '/create/digest', { name: made!.name, action })
    try {
      return await signDigest(key!, digest)
    } catch {
      // the digest carries the owner's nonce; if it moved, ask for a fresh one
      const fresh = await post<{ digest: Hex }>(MERCHANT_URL, '/create/digest', { name: made!.name, action })
      return signDigest(key!, fresh.digest)
    }
  }

  async function payNow(n: number) {
    set(n, { kind: 'busy', text: 'Your agent signs the request twice and pays 0.001 HBAR over x402…' })
    try {
      const r = await post<Pay>(MERCHANT_URL, '/create/pay', { name: made!.name })
      setLastPay(r)
      set(n, r.paid ? { kind: 'done', text: 'Paid and settled on Hedera.', links: [...(r.tx ? [{ label: 'HashScan', href: hashscan(r.tx) }] : []), { label: 'Check it', href: `/agent/${made!.name}` }] } : { kind: 'done', text: 'Refused before any money moved.' })
    } catch (e) {
      set(n, { kind: 'error', text: (e as Error).message })
    }
  }

  return (
    <main ref={root} className="grid gap-3 px-3 pb-24 pt-20 sm:px-4 lg:grid-cols-[1fr_1.25fr]">
      <Aside title="Make an agent." sub="Yours in a minute." intro="Your passkey becomes the owner of a name under agentag.eth. You get an agent under it, sign its budget, and watch it pay. No wallet, no gas, no seed phrase." items={STEPS} active={done} />
      {!ready ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton px h-56" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <Step n={1} title={key ? 'Your passkey' : 'Create a passkey'} done={!!key}>
            {key ? (
              <>
                <p className="text-sm text-ink-2">Signed in as {key.label}. Bans and reputation attach to this passkey, whatever wallets your agents use.</p>
                {!made && (
                  <Button variant="ghost" className="mt-3 -ml-3" onClick={() => (forgetPasskey(), setKey(null))}>
                    Use a different passkey
                  </Button>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-ink-2">Your device keeps the private key. Face ID or a fingerprint unlocks it each time you sign.</p>
                <div className="mt-5 flex gap-2">
                  <Input value={who} onChange={setWho} placeholder="Your name" />
                  <Button
                    busy={status[1]?.kind === 'busy'}
                    disabled={!who.trim()}
                    onClick={async () => {
                      set(1, { kind: 'busy', text: '' })
                      try {
                        setKey(await createPasskey(who.trim()))
                        set(1, { kind: 'idle' })
                      } catch (e) {
                        set(1, { kind: 'error', text: (e as Error).message })
                      }
                    }}
                  >
                    Create passkey
                  </Button>
                </div>
              </>
            )}
            <StatusLine status={status[1] ?? { kind: 'idle' }} />
          </Step>

          <Step n={2} title="Pick your name" locked={!key} done={!!made}>
            {made ? (
              <>
                <Field label="Your owner name" value={made.ownerName} />
                <Field label="Your agent" value={made.name} href={`/agent/${made.name}`} />
                <Field label="Agent wallet, also its Hedera account" value={`${made.wallet} · ${made.hedera}`} />
              </>
            ) : (
              <>
                <p className="text-sm text-ink-2">You get {label || 'name'}.{PARENT}, vouching for your passkey, and agent.{label || 'name'}.{PARENT} under it.</p>
                <div className="mt-5 flex gap-2">
                  <Input value={label} onChange={(v) => setLabel(v.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="melis" suffix={`.${PARENT}`} mono />
                  <Button
                    busy={status[2]?.kind === 'busy'}
                    disabled={!valid || !key}
                    onClick={async () => {
                      set(2, { kind: 'busy', text: 'Registering your name and agent on ENS, and opening its Hedera account. About 30 seconds.' })
                      try {
                        setMade(await post<Made>(MERCHANT_URL, '/create/start', { label, qx: key!.qx, qy: key!.qy }))
                        set(2, { kind: 'idle' })
                      } catch (e) {
                        set(2, { kind: 'error', text: (e as Error).message })
                      }
                    }}
                  >
                    Claim it
                  </Button>
                </div>
              </>
            )}
            <StatusLine status={status[2] ?? { kind: 'idle' }} />
          </Step>

          <Step n={3} title="Give it a budget" locked={!made} done={mandated}>
            <p className="text-sm text-ink-2">
              {made ? `${Number(made.mandate.cap) / 1e8} HBAR, only at ${made.mandate.scope}, until ${new Date(Number(made.mandate.expiry) * 1000).toLocaleDateString()}.` : 'A spending cap, the hosts it may pay, and an expiry.'} Your passkey signs it; a relayer pays the gas.
            </p>
            {made && !mandated && (
              <Button
                className="mt-5"
                busy={status[3]?.kind === 'busy'}
                onClick={async () => {
                  set(3, { kind: 'busy', text: 'Waiting for your passkey…' })
                  try {
                    const auth = await sign('issue')
                    set(3, { kind: 'busy', text: 'Submitting the mandate on Sepolia…' })
                    const { hash } = await post<{ hash: string }>(MERCHANT_URL, '/create/mandate', { name: made.name, auth })
                    setMandated(true)
                    set(3, { kind: 'done', text: 'Mandate active.', links: [{ label: 'View transaction', href: etherscan(hash) }] })
                  } catch (e) {
                    set(3, { kind: 'error', text: (e as Error).message })
                  }
                }}
              >
                Sign the mandate
              </Button>
            )}
            <StatusLine status={status[3] ?? { kind: 'idle' }} />
          </Step>

          <Step n={4} title="Let it pay" locked={!mandated} done={!!lastPay?.paid}>
            <p className="text-sm text-ink-2">Your agent buys an HBAR price signal from the live merchant. The merchant checks name, owner, mandate, record and both signatures first.</p>
            {mandated && !revoked && (
              <Button className="mt-5" busy={status[4]?.kind === 'busy'} onClick={() => payNow(4)}>
                Pay the merchant
              </Button>
            )}
            {lastPay?.checks && !revoked && <Checks checks={lastPay.checks} />}
            <StatusLine status={status[4] ?? { kind: 'idle' }} />
          </Step>

          <Step n={5} title="Cut it off" locked={!lastPay?.paid && !revoked} done={revoked}>
            <p className="text-sm text-ink-2">One passkey signature revokes the mandate. The next payment is refused, wherever the agent tries.</p>
            {lastPay?.paid && !revoked && (
              <Button
                className="mt-5"
                variant="soft"
                busy={status[5]?.kind === 'busy'}
                onClick={async () => {
                  set(5, { kind: 'busy', text: 'Waiting for your passkey…' })
                  try {
                    const auth = await sign('revoke')
                    set(5, { kind: 'busy', text: 'Revoking on Sepolia…' })
                    const { hash } = await post<{ hash: string }>(MERCHANT_URL, '/create/revoke', { name: made!.name, auth })
                    setRevoked(true)
                    set(5, { kind: 'done', text: 'Revoked. Try paying again.', links: [{ label: 'View transaction', href: etherscan(hash) }] })
                  } catch (e) {
                    set(5, { kind: 'error', text: (e as Error).message })
                  }
                }}
              >
                Revoke the mandate
              </Button>
            )}
            {revoked && (
              <Button className="mt-5" busy={status[6]?.kind === 'busy'} onClick={() => payNow(6)}>
                Try to pay anyway
              </Button>
            )}
            {revoked && lastPay && !lastPay.paid && lastPay.checks && <Checks checks={lastPay.checks} focus={['mandate']} />}
            <StatusLine status={status[6] ?? { kind: 'idle' }} />
            <StatusLine status={status[5] ?? { kind: 'idle' }} />
          </Step>
        </div>
      )}
    </main>
  )
}
