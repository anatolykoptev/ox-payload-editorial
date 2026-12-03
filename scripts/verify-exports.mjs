// The release gate that runs after `pnpm build`: every entry the package.json export map names exists in dist, loads in
// plain Node by its package name (self-reference), and carries its canary export; the stylesheet is non-empty.
import { readFileSync, statSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const canary = {
  './markdown': 'markdownCompanion',
  './blocks': 'Callout',
  './body': 'PostBody',
  './plugin': 'editorialPlugin',
}

let failed = false
const fail = (msg) => {
  failed = true
  console.error(`FAIL ${msg}`)
}

for (const [entry, target] of Object.entries(pkg.exports)) {
  // Every file the entry names: the runtime target AND the declaration target (a typo in `types` leaves the JS import green
  // and breaks the consuming site's typecheck).
  const files = typeof target === 'string' ? [target] : [target.types, target.import].filter(Boolean)
  if (typeof target !== 'string' && !target.types) fail(`${entry}: no "types" target`)
  let missing = false
  for (const file of files) {
    try {
      if (statSync(file).size === 0) fail(`${entry}: ${file} is empty`)
    } catch {
      fail(`${entry}: ${file} does not exist (run the build first)`)
      missing = true
    }
  }
  if (missing) continue
  if (entry in canary) {
    const mod = await import(`${pkg.name}${entry.slice(1)}`).catch((e) => fail(`${entry}: import failed: ${e.message}`))
    if (mod && typeof mod[canary[entry]] === 'undefined') fail(`${entry}: no export ${canary[entry]}`)
  }
}

const css = readFileSync('dist/styles.css', 'utf8')
if (!/--ed-ink\b/.test(css) || /--(kp|post)-/.test(css)) fail('styles.css must read --ed-* tokens and no site token')
if (failed) process.exit(1)
console.log(`ok: ${Object.keys(pkg.exports).length} exports`)
