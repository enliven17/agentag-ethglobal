import { ringCells } from '@/lib/ring'

export { ringCells }

// the site is dark, so the hot band is always white
export function PixelMark({ radius = 14, className, mono = false }: { radius?: number; className?: string; mono?: boolean; light?: boolean }) {
  const { n, cells } = ringCells(radius)
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className={className} shapeRendering="crispEdges" aria-hidden>
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          data-cell
          data-d={c.d.toFixed(3)}
          x={c.x + 0.1}
          y={c.y + 0.1}
          width={0.8}
          height={0.8}
          fill={mono ? 'currentColor' : c.hot ? '#ffffff' : 'var(--color-pastel)'}
        />
      ))}
    </svg>
  )
}
