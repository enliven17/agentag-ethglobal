'use client'

import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { MERCHANT_URL } from './PayDemo'

export type MerchantChain = { chainId: number; name: string; symbol: string }
// what the merchant ran on before it took payment on several chains
export const BASE_SEPOLIA: MerchantChain = { chainId: 84532, name: 'Base Sepolia', symbol: 'USDC' }

// the chains the merchant takes v2 payments on, asked once per page
export function useMerchantChains() {
  const [chains, setChains] = useState<MerchantChain[]>([BASE_SEPOLIA])
  const [picked, setPicked] = useState<number | null>(null)
  useEffect(() => {
    fetch(`${MERCHANT_URL}/v2/`)
      .then((r) => r.json())
      .then((d) => Array.isArray(d.chains) && d.chains.length && setChains(d.chains))
      .catch(() => {})
  }, [])
  return { chains, chain: chains.find((c) => c.chainId === picked) ?? chains[0], pick: setPicked }
}

// hidden while there is nothing to choose
export function ChainPicker({ chains, chain, pick, disabled }: { chains: MerchantChain[]; chain: MerchantChain; pick: (id: number) => void; disabled?: boolean }) {
  if (chains.length < 2) return null
  return (
    <div role="radiogroup" aria-label="Chain" className="flex flex-wrap gap-1">
      {chains.map((c) => (
        <button
          key={c.chainId}
          type="button"
          role="radio"
          aria-checked={c.chainId === chain.chainId}
          disabled={disabled}
          onClick={() => pick(c.chainId)}
          className={clsx('hud px px-sm px-3.5 py-2.5 transition-colors duration-300 disabled:opacity-50', c.chainId === chain.chainId ? 'bg-white text-navy' : 'text-pastel hover:bg-white/10 hover:text-white')}
        >
          {c.name}
        </button>
      ))}
    </div>
  )
}
