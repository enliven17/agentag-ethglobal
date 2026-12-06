'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import clsx from 'clsx'
import { isAddress, type Address } from 'viem'
import { normalize } from 'viem/ens'
import { KEYS, mandateAbi, UNIVERSAL_RESOLVER } from '@agentag/core'
import { Button } from '@/components/Button'
import { PixelMark } from '@/components/PixelMark'
import { createPasskey, forgetPasskey, loadPasskey, signDigest, type Passkey } from '@/lib/passkey'
import { MANDATE, publicClient } from '@/lib/chain'
import { MERCHANT_URL } from '@/components/PayDemo'

type Status = { kind: 'idle' } | { kind: 'busy'; text: string } | { kind: 'done'; text: string; hash?: string; href?: string } | { kind: 'error'; text: string }

export default function Console() {
  const root = useRef<HTMLDivElement>(null)
  const [key, setKey] = useState<Passkey | null>(null)
  const [owner, setOwner] = useState<`0x${string}` | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setKey(loadPasskey())
    setReady(true)
  }, [])

  useEffect(() => {
    if (!key) return setOwner(null)
    publicClient.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'ownerId', args: [key.qx, key.qy] }).then(setOwner).catch(() => setOwner(null))
  }, [key])

  useGSAP(
    () => {
      if (!ready) return
      gsap.from('[data-step]', { opacity: 0, y: 30, duration: 0.8, ease: 'expo.out', stagger: 0.12, clearProps: 'opacity,transform' })
    },
    { scope: root, dependencies: [ready] },
  )

  return (
    <main ref={root} className="grid gap-3 px-3 pb-24 pt-20 sm:px-4 lg:grid-cols-[1fr_1.25fr]">
      <aside className="px relative overflow-hidden bg-deep p-8 text-white sm:p-12 lg:sticky lg:top-20 lg:h-[calc(100dvh-6rem)]">
        <div className="relative flex h-full flex-col">
          <h1 className="text-[clamp(2.8rem,4.6vw,5rem)] font-semibold leading-[0.92] tracking-[-0.05em]">
            Own your agent.
            <span className="block font-light text-pastel">No gas, no seed phrase.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-2">Prove who you are with a passkey, vouch for your agent from your ENS name, then give it a budget.</p>
          <ol className="mt-auto space-y-1 pt-10">
            {['Passkey on this device', 'Vouch from your ENS name', 'Mandate signed on Sepolia'].map((t, i) => (
              <li key={t} className="flex items-center gap-4 bg-white/4 px-5 py-4 odd:bg-white/6">
                <span className="font-mono text-sm text-pastel/60">0{i + 1}</span>
                <span className="flex-1 text-[15px]">{t}</span>
                <span className={clsx('size-2.5', i === 0 && key ? 'bg-white' : 'bg-white/15')} />
              </li>
            ))}
          </ol>
        </div>
      </aside>
      {!ready ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton px h-56" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <PasskeyStep keyPair={key} owner={owner} onKey={setKey} />
          <LinkStep owner={owner} />
          <MandateStep keyPair={key} owner={owner} />
        </div>
      )}
    </main>
  )
}

function Step({ n, title, done, locked, children }: { n: number; title: string; done?: boolean; locked?: boolean; children: React.ReactNode }) {
  return (
    <section data-step className={clsx('px bg-deep p-8 transition-opacity duration-500 sm:p-10', locked && 'pointer-events-none opacity-45')}>
      <div className="flex items-center gap-3">
        <span className={clsx('px px-sm grid size-9 place-items-center font-mono text-sm transition-colors duration-500', done ? 'bg-periwinkle text-white' : 'bg-surface-3 text-ink-2')}>{n}</span>
        <h2 className="text-2xl font-semibold tracking-tight text-white">{title}</h2>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  )
}

function PasskeyStep({ keyPair, owner, onKey }: { keyPair: Passkey | null; owner: string | null; onKey: (k: Passkey | null) => void }) {
  const [label, setLabel] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  if (keyPair)
    return (
      <Step n={1} title="Your passkey" done>
        <p className="text-sm text-ink-2">Signed in as {keyPair.label}. Your owner id is what merchants see and what a ban would attach to.</p>
        <Field label="Owner id" value={owner ?? 'Reading from Sepolia'} copy={!!owner} />
        <Button variant="ghost" className="mt-3 -ml-3" onClick={() => (forgetPasskey(), onKey(null))}>
          Use a different passkey
        </Button>
      </Step>
    )
  return (
    <Step n={1} title="Create a passkey">
      <p className="text-sm text-ink-2">Your device keeps the private key. Face ID or a fingerprint unlocks it every time you sign.</p>
      <div className="mt-5 flex gap-2">
        <Input value={label} onChange={setLabel} placeholder="Melis Yildirim" />
        <Button
          busy={status.kind === 'busy'}
          disabled={!label.trim()}
          onClick={async () => {
            setStatus({ kind: 'busy', text: '' })
            try {
              onKey(await createPasskey(label.trim()))
            } catch (e: any) {
              setStatus({ kind: 'error', text: e.message })
            }
          }}
        >
          Create passkey
        </Button>
      </div>
      <StatusLine status={status} />
    </Step>
  )
}

function LinkStep({ owner }: { owner: string | null }) {
  const [parent, setParent] = useState('')
  const [linked, setLinked] = useState<boolean | null>(null)
  const [checking, setChecking] = useState(false)
  const valid = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(parent.trim())
  const command = `ens set text ${parent.trim() || 'yourname.eth'} --key ${KEYS.owner} --value ${owner ?? '<owner id>'} --chain sepolia`
  return (
    <Step n={2} title="Vouch from your ENS name" locked={!owner} done={!!linked}>
      <p className="text-sm text-ink-2">
        Agents live under your name. Set one text record on it so anyone can see your passkey speaks for every agent below it.
      </p>
      <Field label="Record to set" value={command} copy />
      <div className="mt-4 flex gap-2">
        <Input value={parent} onChange={(v) => (setParent(v), setLinked(null))} placeholder="melis.eth" mono />
        <Button
          variant="soft"
          disabled={!valid}
          busy={checking}
          onClick={async () => {
            setChecking(true)
            const value = await publicClient.getEnsText({ name: normalize(parent.trim()), key: KEYS.owner, universalResolverAddress: UNIVERSAL_RESOLVER }).catch(() => null)
            setLinked(!!owner && value?.toLowerCase() === owner.toLowerCase())
            setChecking(false)
          }}
        >
          Check record
        </Button>
      </div>
      {linked !== null && <p className={clsx('mt-3 text-sm', linked ? 'text-ok' : 'text-rec')}>{linked ? `${parent} vouches for your passkey.` : 'The record is missing or points to another owner.'}</p>}
    </Step>
  )
}

function MandateStep({ keyPair, owner }: { keyPair: Passkey | null; owner: `0x${string}` | null }) {
  const [agent, setAgent] = useState('')
  const [cap, setCap] = useState('50')
  // the live merchant by default, so a mandate made here works against it straight away
  const [sites, setSites] = useState(new URL(MERCHANT_URL).hostname)
  const [days, setDays] = useState('7')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  async function resolveAgent(): Promise<{ address: Address; name?: string }> {
    const v = agent.trim()
    if (isAddress(v)) return { address: v }
    const address = await publicClient.getEnsAddress({ name: normalize(v), universalResolverAddress: UNIVERSAL_RESOLVER })
    if (!address) throw new Error(`${v} has no address record yet`)
    return { address, name: v }
  }

  async function run(action: 'issue' | 'revoke') {
    if (!keyPair || !owner) return
    try {
      setStatus({ kind: 'busy', text: 'Resolving the agent' })
      const { address, name } = await resolveAgent()
      const capUnits = BigInt(Math.round(Number(cap) * 1e8)) // HBAR in tinybars
      const expiry = BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86400)
      const scope = sites.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).join(',')
      const digest =
        action === 'issue'
          ? await publicClient.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'issueDigest', args: [owner, address, capUnits, expiry, scope] })
          : await publicClient.readContract({ address: MANDATE, abi: mandateAbi, functionName: 'revokeDigest', args: [owner, address] })
      setStatus({ kind: 'busy', text: 'Confirm with your passkey' })
      const auth = await signDigest(keyPair, digest)
      setStatus({ kind: 'busy', text: 'Writing to Sepolia' })
      const res = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, qx: keyPair.qx, qy: keyPair.qy, agent: address, cap: capUnits.toString(), expiry: expiry.toString(), scope, auth }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error)
      setStatus({ kind: 'done', text: action === 'issue' ? 'Mandate signed and live.' : 'Mandate revoked.', hash: body.hash, href: name ? `/agent/${name}` : undefined })
    } catch (e: any) {
      setStatus({ kind: 'error', text: e.message ?? 'Something went wrong' })
    }
  }

  return (
    <Step n={3} title="Give your agent a mandate" locked={!owner} done={status.kind === 'done'}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labelled label="Agent name or address" className="sm:col-span-2">
          <Input value={agent} onChange={setAgent} placeholder="shop.melis.eth" mono />
        </Labelled>
        <Labelled label="Spending cap in HBAR">
          <Input value={cap} onChange={(v) => setCap(v.replace(/[^\d.]/g, ''))} mono />
        </Labelled>
        <Labelled label="Valid for days">
          <Input value={days} onChange={(v) => setDays(v.replace(/\D/g, ''))} mono />
        </Labelled>
        <Labelled label="Sites it may pay, comma separated. Empty means any." className="sm:col-span-2">
          <Input value={sites} onChange={setSites} mono />
        </Labelled>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button busy={status.kind === 'busy'} disabled={!agent.trim() || !Number(cap) || !Number(days)} onClick={() => run('issue')}>
          Sign with passkey
        </Button>
        <Button variant="ghost" disabled={!agent.trim() || status.kind === 'busy'} onClick={() => run('revoke')}>
          Revoke
        </Button>
      </div>
      <StatusLine status={status} />
    </Step>
  )
}

function StatusLine({ status }: { status: Status }) {
  const ref = useRef<HTMLDivElement>(null)
  useGSAP(() => {
    if (status.kind !== 'idle') gsap.fromTo(ref.current, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' })
  }, [status])
  if (status.kind === 'idle') return null
  return (
    <div ref={ref} className={clsx('px px-sm mt-4 flex items-center gap-3 px-4 py-3 text-sm', status.kind === 'error' ? 'bg-rec/10 text-rec' : 'bg-white/8 text-white')}>
      {status.kind === 'busy' && <PixelMark radius={4} className="size-5 animate-spin [animation-duration:2.4s]" />}
      <span className="flex-1">{status.text}</span>
      {status.kind === 'done' && status.hash && (
        <a href={`https://sepolia.etherscan.io/tx/${status.hash}`} target="_blank" rel="noreferrer" className="font-mono text-xs hover:underline">
          View transaction
        </a>
      )}
      {status.kind === 'done' && status.href && (
        <Link href={status.href} className="font-medium hover:underline">
          Check it
        </Link>
      )}
    </div>
  )
}

function Input({ value, onChange, placeholder, mono }: { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      spellCheck={false}
      className={clsx('px px-sm h-12 w-full min-w-0 bg-white/6 px-4 text-[15px] outline-none transition-colors duration-300 placeholder:text-ink-3 focus:bg-white/12', mono && 'font-mono')}
    />
  )
}

function Labelled({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={clsx('block space-y-1.5', className)}>
      <span className="text-xs text-ink-3">{label}</span>
      {children}
    </label>
  )
}

function Field({ label, value, copy }: { label: string; value: string; copy?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="px px-sm mt-4 bg-white/6 p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs text-ink-3">{label}</span>
        {copy && (
          <button
            className="text-xs text-white hover:underline"
            onClick={() => {
              navigator.clipboard.writeText(value)
              setCopied(true)
              setTimeout(() => setCopied(false), 1400)
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        )}
      </div>
      <p className="mt-1.5 break-all font-mono text-sm">{value}</p>
    </div>
  )
}
