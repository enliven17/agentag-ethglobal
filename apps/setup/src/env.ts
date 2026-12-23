import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The repo root .env, read and updated in place so every step survives a rerun.
// ENV_FILE points a rehearsal at a copy.
export const ENV_PATH = process.env.ENV_FILE ?? fileURLToPath(new URL('../../../.env', import.meta.url))

export function readEnv(): Record<string, string> {
  if (!existsSync(ENV_PATH)) throw new Error('No .env at the repo root. Copy .env.example to .env first.')
  const out: Record<string, string> = {}
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

export function setEnv(values: Record<string, string>) {
  let text = readFileSync(ENV_PATH, 'utf8')
  for (const [k, v] of Object.entries(values)) {
    const re = new RegExp(`^${k}=.*$`, 'm')
    text = re.test(text) ? text.replace(re, `${k}=${v}`) : `${text.trimEnd()}\n${k}=${v}\n`
  }
  writeFileSync(ENV_PATH, text)
}
