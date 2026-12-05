// Rounded-square ring of pixel cells: a navy outer band and a checkered pastel inner band.
const RING_MID = 0.7
const RING_INNER = 0.48
const CORNER = 0.24

function boxDistance(px: number, py: number, half: number, corner: number) {
  const qx = Math.abs(px) - half + corner
  const qy = Math.abs(py) - half + corner
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner
}

function gauge(px: number, py: number) {
  let lo = 0
  let hi = 3
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (boxDistance(px, py, mid, CORNER * mid) <= 0) hi = mid
    else lo = mid
  }
  return hi
}

type Cell = { x: number; y: number; hot: boolean; d: number; odd: boolean; angle: number }

export function ringCells(radius: number, full = false) {
  const n = Math.ceil(radius) * 2 + 2
  const c = n / 2
  const fold = (i: number) => (Math.abs(2 * i - (n - 1)) - 1) / 2
  const cells: Cell[] = []
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = gauge((x + 0.5 - c) / radius, (y + 0.5 - c) / radius)
      if (d > 1 || d <= RING_INNER) continue
      const hot = d > RING_MID
      const odd = (fold(x) + fold(y)) % 2 === 1
      if (!hot && odd && !full) continue
      cells.push({ x, y, hot, d, odd, angle: Math.atan2(y + 0.5 - c, x + 0.5 - c) })
    }
  }
  return { n, cells }
}

export function PixelMark({ radius = 14, className, mono = false, light = false }: { radius?: number; className?: string; mono?: boolean; light?: boolean }) {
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
          fill={mono ? 'currentColor' : c.hot ? (light ? 'var(--color-plate)' : 'var(--color-navy)') : 'var(--color-pastel)'}
        />
      ))}
    </svg>
  )
}
