// Reuse the packaged-content verifier with this delivery's immutable manifest.
import { fileURLToPath } from 'node:url'

process.argv[3] ??= fileURLToPath(new URL('./build-manifest.json', import.meta.url))
await import('../2026-12-03-question-card-app-install/verify-frozen-content.mjs')
