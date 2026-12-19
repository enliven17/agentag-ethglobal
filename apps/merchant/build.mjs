// Bundles the Express app into a Vercel Build Output API function, so the workspace
// TypeScript packages are compiled here and Vercel gets plain JavaScript.
import { build } from 'esbuild'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'

const out = '.vercel/output'
rmSync(out, { recursive: true, force: true })
const fn = `${out}/functions/index.func`
mkdirSync(fn, { recursive: true })

await build({
  entryPoints: ['src/app.ts'],
  outfile: `${fn}/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
})

writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: 300 }, null, 2))
writeFileSync(`${fn}/package.json`, JSON.stringify({ type: 'module' }))
// the cron closes v2 tabs that are full or near expiry with the best voucher the merchant holds.
// Daily by default (Vercel Hobby allows no more); paid calls also close due tabs as they pass.
const crons = [{ path: '/v2/tabs/close', schedule: process.env.V2_CLOSE_SCHEDULE || '0 4 * * *' }]
writeFileSync(`${out}/config.json`, JSON.stringify({ version: 3, routes: [{ src: '/(.*)', dest: '/index' }], crons }, null, 2))
console.log('built', fn)
