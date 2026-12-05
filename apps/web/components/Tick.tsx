// A 3x3 pixel glyph: a check when ok, a cross when not. Pixel cells match the brand mark.
const CHECK_CELLS = [[0, 1], [1, 2], [2, 0], [2, 1]]
const CROSS_CELLS = [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]]

export function Tick({ ok, pending }: { ok?: boolean; pending?: boolean }) {
  const cells = pending ? [] : ok ? CHECK_CELLS : CROSS_CELLS
  return (
    <span className={`grid size-6 shrink-0 place-items-center rounded-lg ${pending ? 'bg-pastel-2' : ok ? 'bg-periwinkle' : 'bg-rec'}`}>
      <svg viewBox="0 0 3 3" className="size-2.5" shapeRendering="crispEdges" aria-label={pending ? 'Checking' : ok ? 'Passed' : 'Failed'}>
        {cells.map(([x, y]) => (
          <rect key={`${x}${y}`} x={x} y={y} width={0.86} height={0.86} fill="white" />
        ))}
      </svg>
    </span>
  )
}
