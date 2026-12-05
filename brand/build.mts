// Builds every brand asset from code, so the mark here is the exact mark on the site.
// Run from the repo root: pnpm brand
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ringCells } from '../apps/web/lib/ring.ts'

const ROOT = dirname(fileURLToPath(import.meta.url))
const C = { navy: '#1b2d6b', deep: '#05081a', plate: '#0d1440', pastel: '#aebbe0', peri: '#5b6cc4', white: '#ffffff', rec: '#ef2b2d' }
const FONT = readFileSync(join(ROOT, 'fonts/Geist.woff2')).toString('base64')
const fontFace = `<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${FONT}) format('woff2');font-weight:100 900}</style>`

// lowercase pixel letters, 7 rows tall (two ascender rows, five x-height rows)
const GLYPHS: Record<string, string[]> = {
  m: ['00000', '00000', '11110', '10101', '10101', '10101', '10101'],
  a: ['0000', '0000', '1110', '0001', '0111', '1001', '0111'],
  n: ['0000', '0000', '1110', '1001', '1001', '1001', '1001'],
  d: ['0001', '0001', '0111', '1001', '1001', '1001', '0111'],
  t: ['010', '010', '111', '010', '010', '010', '011'],
  e: ['0000', '0000', '0110', '1001', '1111', '1000', '0111'],
}

type Px = { x: number; y: number; fill: string }
const rect = (p: Px, unit: number, ox: number, oy: number) =>
  `<rect x="${(ox + (p.x + 0.1) * unit).toFixed(2)}" y="${(oy + (p.y + 0.1) * unit).toFixed(2)}" width="${(unit * 0.8).toFixed(2)}" height="${(unit * 0.8).toFixed(2)}" fill="${p.fill}"/>`

function markPx(hot: string, band: string, radius = 14) {
  const { n, cells } = ringCells(radius)
  return { n, px: cells.map((c) => ({ x: c.x, y: c.y, fill: c.hot ? hot : band })) }
}

function wordPx(fill: string) {
  const px: Px[] = []
  let x = 0
  for (const ch of 'mandate') {
    const g = GLYPHS[ch]
    g.forEach((row, y) => [...row].forEach((v, i) => v === '1' && px.push({ x: x + i, y, fill })))
    x += g[0].length + 1
  }
  return { w: x - 1, h: 7, px }
}

const svg = (w: number, h: number, body: string, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${extra}${body}</svg>\n`
const bg = (w: number, h: number, fill: string) => `<rect width="${w}" height="${h}" fill="${fill}"/>`

// faint dot grid like the hero screen
function grid(w: number, h: number, step: number) {
  let out = ''
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) out += `<rect x="${x - 1.5}" y="${y - 1.5}" width="3" height="3" fill="${C.peri}" opacity="0.14"/>`
  return out
}

function mark(size: number, hot: string, band: string, ox = 0, oy = 0) {
  const m = markPx(hot, band)
  const unit = size / m.n
  return m.px.map((p) => rect(p, unit, ox, oy)).join('')
}

function word(height: number, fill: string, ox = 0, oy = 0) {
  const w = wordPx(fill)
  const unit = height / w.h
  return { body: w.px.map((p) => rect(p, unit, ox, oy)).join(''), width: w.w * unit }
}

// mark + wordmark side by side; the wordmark is half the mark's height and sits on its centre line
function lockup(markSize: number, hot: string, band: string, text: string, ox = 0, oy = 0) {
  const wh = markSize * 0.56
  const gap = markSize * 0.2
  const w = word(wh, text, ox + markSize + gap, oy + (markSize - wh) / 2)
  return { body: mark(markSize, hot, band, ox, oy) + w.body, width: markSize + gap + w.width }
}

const files: Record<string, string> = {}
const themes = {
  dark: { bg: C.deep, hot: C.white, band: C.pastel, text: C.white },
  navy: { bg: C.navy, hot: C.white, band: C.pastel, text: C.white },
  light: { bg: C.white, hot: C.navy, band: C.pastel, text: C.navy },
}

// logo: mark, wordmark and lockups, transparent, one per colourway
for (const [name, t] of Object.entries(themes)) {
  if (name === 'navy') continue
  files[`logo/mark-${name}.svg`] = svg(300, 300, mark(300, t.hot, t.band))
  const w = word(70, t.text)
  files[`logo/wordmark-${name}.svg`] = svg(Math.ceil(w.width), 70, w.body)
  const l = lockup(120, t.hot, t.band, t.text)
  files[`logo/lockup-${name}.svg`] = svg(Math.ceil(l.width), 120, l.body)
  const sw = word(56, t.text)
  const stackW = Math.max(220, Math.ceil(sw.width))
  const s = mark(160, t.hot, t.band, (stackW - 160) / 2, 0) + word(56, t.text, (stackW - sw.width) / 2, 200).body
  files[`logo/stacked-${name}.svg`] = svg(stackW, 256, s)
}
files['logo/mark-mono.svg'] = svg(300, 300, mark(300, 'currentColor', 'currentColor'))

// app icon and favicon: mark on a navy tile
const tile = (size: number, fill: string, hot: string, band: string, pad = 0.2) =>
  svg(size, size, `<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="${fill}" shape-rendering="geometricPrecision"/>` + mark(size * (1 - pad * 2), hot, band, size * pad, size * pad))
files['icon/app-icon.svg'] = tile(1024, C.navy, C.white, C.pastel)
files['icon/app-icon-dark.svg'] = tile(1024, C.deep, C.white, C.pastel)
files['icon/favicon.svg'] = tile(64, C.navy, C.white, C.pastel, 0.14)

// social: avatar, banners, link preview
for (const [name, t] of Object.entries({ navy: themes.navy, dark: themes.dark })) {
  files[`social/avatar-${name}.svg`] = svg(1024, 1024, bg(1024, 1024, t.bg) + mark(600, t.hot, t.band, 212, 212))
}

function banner(w: number, h: number, tagline: string, sub: string) {
  const markSize = Math.min(h * 0.36, w * 0.13)
  const l = lockup(markSize, C.white, C.pastel, C.white, w * 0.07, h * 0.2)
  const textY = h * 0.2 + markSize + h * 0.2
  const words =
    `<text x="${w * 0.07}" y="${textY}" font-family="Geist" font-weight="600" font-size="${h * 0.1}" letter-spacing="-0.03em" fill="${C.white}" shape-rendering="geometricPrecision">${tagline}</text>` +
    `<text x="${w * 0.07}" y="${textY + h * 0.12}" font-family="Geist" font-weight="300" font-size="${h * 0.1}" letter-spacing="-0.03em" fill="${C.pastel}" shape-rendering="geometricPrecision">${sub}</text>`
  // a big ghost ring bleeding off the right edge
  const gs = Math.min(h * 0.9, w * 0.3)
  const ghost = mark(gs, C.peri, C.peri, w - gs * 1.05, (h - gs) / 2).replaceAll("<rect ", "<rect opacity=\"0.22\" ")
  return svg(w, h, bg(w, h, C.deep) + grid(w, h, 28) + (w / h > 2 ? ghost : "") + l.body + words, fontFace)
}
files['social/banner-x.svg'] = banner(1500, 500, 'Know whose agent pays you.', 'Before the money moves.')
files['social/banner-linkedin.svg'] = banner(1584, 396, 'Know whose agent pays you.', 'Before the money moves.')
files['social/og.svg'] = banner(1200, 630, 'Know whose agent pays you.', 'Before the money moves.')

for (const [path, body] of Object.entries(files)) {
  mkdirSync(dirname(join(ROOT, path)), { recursive: true })
  writeFileSync(join(ROOT, path), body)
}

// PNG exports through headless Chromium
const PNGS: [string, number, number][] = [
  ['icon/app-icon.svg', 1024, 1024],
  ['icon/app-icon-dark.svg', 1024, 1024],
  ['icon/favicon.svg', 32, 32],
  ['icon/favicon.svg', 180, 180],
  ['social/avatar-navy.svg', 1024, 1024],
  ['social/avatar-navy.svg', 400, 400],
  ['social/avatar-dark.svg', 1024, 1024],
  ['social/banner-x.svg', 1500, 500],
  ['social/banner-linkedin.svg', 1584, 396],
  ['social/og.svg', 1200, 630],
  ['logo/lockup-dark.svg', 0, 0],
  ['logo/lockup-light.svg', 0, 0],
]
const { chromium } = await import('playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage()
for (const [src, w, h] of PNGS) {
  const body = readFileSync(join(ROOT, src), 'utf8')
  const [, sw, sh] = body.match(/width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/)!.map(Number)
  const W = w || sw * 2
  const H = h || sh * 2
  await page.setViewportSize({ width: W, height: H })
  await page.setContent(`<html><body style="margin:0;background:transparent">${body.replace(/width="[\d.]+" height="[\d.]+"/, `width="${W}" height="${H}"`)}</body></html>`)
  const out = src.replace('.svg', w ? `-${w}.png` : '.png')
  await page.screenshot({ path: join(ROOT, out), omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } })
  console.log(out)
}
await browser.close()
