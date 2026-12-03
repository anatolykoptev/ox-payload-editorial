// tsc emits no CSS: copy the one stylesheet next to the built entries so `ox-payload-editorial/styles.css` resolves.
import { copyFileSync, mkdirSync } from 'node:fs'

mkdirSync('dist', { recursive: true })
copyFileSync('src/styles.css', 'dist/styles.css')
