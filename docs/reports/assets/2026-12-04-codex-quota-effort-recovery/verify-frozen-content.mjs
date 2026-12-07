process.argv[3] = new URL('./build-manifest.json', import.meta.url).pathname
await import('../2026-12-03-question-card-app-install/verify-frozen-content.mjs')
