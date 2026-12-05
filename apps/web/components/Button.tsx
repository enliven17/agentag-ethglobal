import clsx from 'clsx'
import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'soft' | 'ghost'; busy?: boolean }

export function Button({ variant = 'solid', busy, className, children, disabled, ...rest }: Props) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={clsx(
        'relative inline-flex h-11 shrink-0 items-center whitespace-nowrap justify-center gap-2 rounded-full px-5 text-sm font-medium transition-[transform,background-color,box-shadow] duration-300 ease-[var(--ease-out-soft)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
        variant === 'solid' && 'bg-navy text-white shadow-pop hover:bg-navy-2',
        variant === 'soft' && 'bg-pastel-2 text-navy hover:bg-pastel/60',
        variant === 'ghost' && 'text-ink-2 hover:bg-black/5 hover:text-ink',
        className,
      )}
    >
      <span className={clsx('transition-opacity', busy && 'opacity-0')}>{children}</span>
      {busy && <Spinner className="absolute" />}
    </button>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx('size-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} aria-label="Loading" />
}
