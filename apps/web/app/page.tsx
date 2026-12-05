import { Hero } from '@/sections/Hero'
import { Statement } from '@/sections/Statement'
import { Product } from '@/sections/Product'
import { ScrubChecks } from '@/sections/ScrubChecks'
import { OwnerBan } from '@/sections/OwnerBan'
import { Live } from '@/sections/Live'
import { Footer } from '@/sections/Footer'
import { Marquee } from '@/components/Marquee'

export default function Home() {
  return (
    <>
      <main>
        <Hero />
        <Marquee items={['ENS names', 'Passkey owners', 'Spending mandates', 'x402 on Hedera', 'HCS records', 'Owner bans']} />
        <Statement />
        <Product />
        <ScrubChecks />
        <OwnerBan />
        <Live />
      </main>
      <Footer />
    </>
  )
}
