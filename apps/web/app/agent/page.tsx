import { Lookup } from '@/components/Lookup'
import { Reveal } from '@/components/Reveal'

export default function AgentIndex() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-32">
      <Reveal>
        <h1 data-reveal className="text-5xl font-semibold tracking-[-0.04em] text-white">Check an agent.</h1>
        <p data-reveal className="mt-4 text-lg text-ink-2">Type its ENS name to see who owns it, what it may spend and how its owner has behaved.</p>
        <div data-reveal className="mt-8">
          <Lookup />
        </div>
      </Reveal>
    </main>
  )
}
