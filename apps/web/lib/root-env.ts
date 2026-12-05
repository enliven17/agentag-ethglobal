import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// The repo-root .env shared with the merchant and agent, for local dev. On Vercel it does not exist
// and values come from the project settings. Values already set always win.
export function rootEnv(): Record<string, string> {
  const path = resolve(process.cwd(), '../../.env')
  if (!existsSync(path)) return {}
  const out: Record<string, string> = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && m[2] && !process.env[m[1]]) out[m[1]] = m[2]
  }
  return out
}
