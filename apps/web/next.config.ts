import type { NextConfig } from 'next'
import { rootEnv } from './lib/root-env'

// public values from the repo-root .env are inlined at build; server values load at runtime in lib/env.ts
const publicEnv = Object.fromEntries(Object.entries(rootEnv()).filter(([k]) => k.startsWith('NEXT_PUBLIC_')))

const config: NextConfig = {
  transpilePackages: ['@agentag/core'],
  devIndicators: false,
  env: publicEnv,
}

export default config
