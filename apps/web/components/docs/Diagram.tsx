import clsx from 'clsx'

// Brand diagrams in SVG: stepped-corner boxes like the .px panels, links drawn as square
// pixel dashes that flow toward the arrow. Coordinates are viewBox units; links are axis-aligned polylines.

type Tone = 'plate' | 'white' | 'rec' | 'ghost'
export type Node = { id: string; x: number; y: number; w?: number; h?: number; title: string; sub?: string; tone?: Tone }
export type Link = { path: [number, number][]; label?: string; at?: [number, number]; tone?: 'pastel' | 'white' | 'rec' | 'dim'; flow?: boolean }

const S = 6 // corner step, same as .px
const BOX = {
  plate: { fill: '#131c50', title: '#ffffff', sub: '#aebbe0' },
  white: { fill: '#ffffff', title: '#1b2d6b', sub: '#5b6cc4' },
  rec: { fill: '#ef2b2d', title: '#ffffff', sub: '#ffd9d9' },
  ghost: { fill: 'rgba(91,108,196,0.14)', title: '#eef1fb', sub: '#a9b3d8' },
}
const LINE = { pastel: '#aebbe0', white: '#ffffff', rec: '#ef2b2d', dim: 'rgba(174,187,224,0.35)' }

const stepped = (x: number, y: number, w: number, h: number) =>
  [
    [x, y + 2 * S], [x + S, y + 2 * S], [x + S, y + S], [x + 2 * S, y + S], [x + 2 * S, y],
    [x + w - 2 * S, y], [x + w - 2 * S, y + S], [x + w - S, y + S], [x + w - S, y + 2 * S], [x + w, y + 2 * S],
    [x + w, y + h - 2 * S], [x + w - S, y + h - 2 * S], [x + w - S, y + h - S], [x + w - 2 * S, y + h - S], [x + w - 2 * S, y + h],
    [x + 2 * S, y + h], [x + 2 * S, y + h - S], [x + S, y + h - S], [x + S, y + h - 2 * S], [x, y + h - 2 * S],
  ].map((p) => p.join(',')).join(' ')

// a pixel arrowhead: three bars narrowing toward the tip
function head([x, y]: [number, number], [dx, dy]: [number, number], fill: string) {
  return [0, 1, 2].map((i) => {
    const half = 8 - i * 3
    const back = 12 - i * 4
    const cx = x - dx * back
    const cy = y - dy * back
    return dx ? (
      <rect key={i} x={cx - (dx > 0 ? 0 : 4)} y={cy - half} width={4} height={half * 2} fill={fill} />
    ) : (
      <rect key={i} x={cx - half} y={cy - (dy > 0 ? 0 : 4)} width={half * 2} height={4} fill={fill} />
    )
  })
}

export function Diagram({ nodes, links, width = 960, height, className, title }: { nodes: Node[]; links: Link[]; width?: number; height: number; className?: string; title: string }) {
  return (
    <figure className={clsx('px my-8 overflow-x-auto bg-deeper p-4 sm:p-6', className)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full min-w-[640px]" role="img" aria-label={title} shapeRendering="crispEdges">
        {links.map((l, i) => {
          const color = LINE[l.tone ?? 'pastel']
          const d = l.path.map((p, j) => `${j ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')
          const [a, b] = l.path.slice(-2)
          const dir: [number, number] = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])]
          const [p0, p1] = l.path
          const at = l.at ?? [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]
          return (
            <g key={i}>
              <path d={d} fill="none" stroke={color} strokeWidth={4} strokeDasharray="4 6" className={l.flow === false ? undefined : 'diagram-flow'} />
              {head(b, dir, color)}
              {l.label && (
                <g>
                  <rect x={at[0] - l.label.length * 3.6 - 8} y={at[1] - 11} width={l.label.length * 7.2 + 16} height={22} fill="#0a1033" />
                  <text x={at[0]} y={at[1] + 4} textAnchor="middle" fontSize={12} fill={color === LINE.dim ? '#a9b3d8' : color} className="font-mono" shapeRendering="geometricPrecision">
                    {l.label}
                  </text>
                </g>
              )}
            </g>
          )
        })}
        {nodes.map((n) => {
          const w = n.w ?? 200
          const h = n.h ?? 76
          const t = BOX[n.tone ?? 'plate']
          return (
            <g key={n.id}>
              <polygon points={stepped(n.x, n.y, w, h)} fill={t.fill} />
              <text x={n.x + 18} y={n.y + (n.sub ? h / 2 - 4 : h / 2 + 5)} fontSize={15} fontWeight={600} fill={t.title} shapeRendering="geometricPrecision">
                {n.title}
              </text>
              {n.sub && (
                <text x={n.x + 18} y={n.y + h / 2 + 16} fontSize={12} fill={t.sub} className="font-mono" shapeRendering="geometricPrecision">
                  {n.sub}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <figcaption className="mt-3 text-sm text-ink-3">{title}</figcaption>
    </figure>
  )
}
