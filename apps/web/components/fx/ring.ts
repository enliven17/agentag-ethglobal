// A tiny software renderer: a thick rounded-square ring (the brand mark in 3D), splatted into a
// brightness grid with a z-buffer and Lambert shading. Effects then draw that grid however they like.

const ALONG = 360
const AROUND = 40
const TUBE = 0.27
const LIGHT = (() => {
  const v = [-0.45, -0.55, 0.7]
  const l = Math.hypot(...v)
  return v.map((x) => x / l)
})()

// centreline of a superellipse (n = 4) with its in-plane outward normal
const path = Array.from({ length: ALONG }, (_, i) => {
  const t = (i / ALONG) * Math.PI * 2
  const c = Math.cos(t)
  const s = Math.sin(t)
  const x = Math.sign(c) * Math.abs(c) ** 0.5
  const y = Math.sign(s) * Math.abs(s) ** 0.5
  // gradient of |x|^4 + |y|^4 is the normal
  const nx = Math.sign(x) * Math.abs(x) ** 3
  const ny = Math.sign(y) * Math.abs(y) ** 3
  const nl = Math.hypot(nx, ny) || 1
  return { x: x * 0.72, y: y * 0.72, nx: nx / nl, ny: ny / nl }
})

const ring = Array.from({ length: AROUND }, (_, j) => {
  const p = (j / AROUND) * Math.PI * 2
  return { c: Math.cos(p), s: Math.sin(p) }
})

export function renderRing(size: number, yaw: number, pitch: number, out?: Float32Array) {
  const grid = out && out.length === size * size ? out.fill(0) : new Float32Array(size * size)
  const depth = new Float32Array(size * size).fill(-Infinity)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const half = size / 2
  const scale = size * 0.42
  for (const q of path) {
    for (const r of ring) {
      // point and normal on the tube surface
      let nx = r.c * q.nx
      let ny = r.c * q.ny
      let nz = r.s
      let x = q.x + TUBE * nx
      let y = q.y + TUBE * ny
      let z = TUBE * nz
      // yaw around Y, then pitch around X
      ;[x, z] = [x * cy + z * sy, -x * sy + z * cy]
      ;[nx, nz] = [nx * cy + nz * sy, -nx * sy + nz * cy]
      ;[y, z] = [y * cp - z * sp, y * sp + z * cp]
      ;[ny, nz] = [ny * cp - nz * sp, ny * sp + nz * cp]
      const persp = 1 / (1.9 - z * 0.35)
      const u = Math.floor(half + x * scale * persp * 1.9)
      const v = Math.floor(half + y * scale * persp * 1.9)
      if (u < 0 || v < 0 || u >= size || v >= size) continue
      const k = v * size + u
      if (z <= depth[k]) continue
      depth[k] = z
      const lambert = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2])
      grid[k] = Math.min(1, 0.12 + lambert * 0.95)
    }
  }
  return grid
}
