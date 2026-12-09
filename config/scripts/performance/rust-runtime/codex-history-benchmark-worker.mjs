import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'

const require = createRequire(import.meta.url)
const [, , bundlePath, filePath, rootDir, sessionId] = process.argv
const { prepareLegacyTranscriptImport } = require(bundlePath)

const start = performance.now()
const result = await prepareLegacyTranscriptImport({
  agent: 'codex',
  sessionId,
  options: {
    filePath,
    codexSessionsDirs: [rootDir],
    source: { providerSessionId: sessionId, workspaceCwd: '/workspace' }
  }
})
const durationMs = performance.now() - start
if (!result.ok) {
  throw new Error(`Import failed: ${result.error}`)
}
const digest = createHash('sha256')
  .update(JSON.stringify({ sourceEmpty: result.sourceEmpty, items: result.items }))
  .digest('hex')

process.stdout.write(
  `${JSON.stringify({
    durationMs,
    items: result.items.length,
    digest,
    nodeRssBytes: process.memoryUsage.rss()
  })}\n`
)
