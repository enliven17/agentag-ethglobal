import clsx from 'clsx'
import { PixelMark } from './PixelMark'

// The pixel ring, then the name. With spin on, a light keeps running around the ring.
export function Wordmark({ className, ring = 6, spin = false }: { className?: string; ring?: number; spin?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-[0.24em] font-semibold tracking-[-0.04em]', className)} role="img" aria-label="mandote">
      <span data-char className="inline-block">
        <PixelMark radius={ring} spin={spin} full={ring < 6} className="block size-[0.84em]" />
      </span>
      <span className="inline-flex" aria-hidden>
        {'mandote'.split('').map((c, i) => (
          <span key={i} data-char className="inline-block">
            {c}
          </span>
        ))}
      </span>
    </span>
  )
}
