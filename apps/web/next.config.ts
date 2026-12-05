import type { NextConfig } from 'next'
import { loadEnvConfig } from '@next/env'
import { resolve } from 'node:path'

// one .env at the repo root serves the web app, the merchant and the agent
loadEnvConfig(resolve(process.cwd(), '../..'))

const config: NextConfig = {
  transpilePackages: ['@ethglobal/core'],
}

export default config
