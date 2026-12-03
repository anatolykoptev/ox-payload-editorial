// Switch the dev install to the Payload major under test: `node scripts/use-payload.mjs 3|4`.
// 3 is what package.json and the lockfile already pin, so it only checks. 4 re-pins the three Payload dev dependencies to
// the exact beta below (Payload 4 is still pre-release, so it is never a range) and installs. CI runs this once per
// `payload-major` matrix leg; locally, `git checkout package.json pnpm-lock.yaml && pnpm install` switches back.
// The release-age cooldown (`minimumReleaseAge` in pnpm-workspace.yaml) still applies: bump a pin only once it is old enough.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const V4 = '4.0.0-beta.12'
const PACKAGES = ['payload', '@payloadcms/richtext-lexical', '@payloadcms/db-sqlite']

const major = process.argv[2]
if (major !== '3' && major !== '4') {
  console.error('usage: node scripts/use-payload.mjs 3|4')
  process.exit(2)
}

if (major === '4') {
  const add = spawnSync('pnpm', ['add', '--save-dev', '--save-exact', ...PACKAGES.map((name) => `${name}@${V4}`)], { stdio: 'inherit' })
  if (add.status !== 0) process.exit(add.status ?? 1)
}

// A matrix leg that silently ran the other major would test nothing: read back what is installed.
const installed = JSON.parse(readFileSync(new URL('../node_modules/payload/package.json', import.meta.url), 'utf8')).version
if (installed.split('.')[0] !== major) {
  console.error(`expected Payload ${major}.x installed, found ${installed}`)
  process.exit(1)
}
console.log(`Payload ${installed} installed`)
