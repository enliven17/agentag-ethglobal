// pnpm v2:abi: rewrites packages/core/src/v2/abi.ts from contracts/out. Run `forge build` first.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const abi = (path: string) => JSON.parse(readFileSync(`${ROOT}contracts/out/${path}.json`, 'utf8')).abi as unknown
const ABIS = {
  ownerRegistryAbi: 'OwnerRegistry.sol/OwnerRegistry',
  mandateVaultAbi: 'MandateVault.sol/MandateVault',
  // the library has a contract of the same name, so forge puts ours under out/v2/
  pqVerifierAbi: 'v2/MLDSAVerifier.sol/MLDSAVerifier',
}
const head = `// Generated from contracts/out by \`pnpm v2:abi\`; rerun it after changing contracts/src/v2.
// OwnerRegistry, MandateVault and the v2 ML-DSA-87 verifier adapter (src/v2/MLDSAVerifier.sol).
`
const body = Object.entries(ABIS).map(([name, path]) => `export const ${name} = ${JSON.stringify(abi(path), null, 2)} as const\n`)
writeFileSync(`${ROOT}packages/core/src/v2/abi.ts`, [head, ...body].join('\n'))
console.log('wrote packages/core/src/v2/abi.ts')
