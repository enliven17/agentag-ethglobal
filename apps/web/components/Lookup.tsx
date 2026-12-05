'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from './Button'

export function Lookup({ initial = '' }: { initial?: string }) {
  const router = useRouter()
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const valid = /^[a-z0-9-]+(\.[a-z0-9-]+)+\.eth$/i.test(name.trim())
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        setBusy(true)
        router.push(`/agent/${encodeURIComponent(name.trim().toLowerCase())}`)
      }}
      className="px flex items-center gap-2 bg-white/8 p-1.5 transition-colors duration-300 focus-within:bg-white/12"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="shop.melis.eth"
        spellCheck={false}
        autoCapitalize="none"
        aria-label="Agent ENS name"
        className="h-12 min-w-0 flex-1 bg-transparent px-4 font-mono text-[15px] outline-none placeholder:text-ink-3"
      />
      <Button type="submit" disabled={!valid} busy={busy}>
        Check agent
      </Button>
    </form>
  )
}
