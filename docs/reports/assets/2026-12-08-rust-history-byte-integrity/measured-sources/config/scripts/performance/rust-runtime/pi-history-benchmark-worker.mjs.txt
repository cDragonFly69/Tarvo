import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'

const [bundle, filePath] = process.argv.slice(2)
const { createPiTranscriptCollector, decodeTranscriptStream } = await import(
  pathToFileURL(bundle).href
)
const hash = createHash('sha256')
let records = 0
let messages = 0
const started = performance.now()
const collector = createPiTranscriptCollector(
  (message, identity) => ({ message, identity }),
  (line, index) => ({ line, index })
)
try {
  const read = await decodeTranscriptStream(
    createReadStream(filePath),
    'benchmark.jsonl',
    0,
    (line, fallbackId) => {
      collector.record(line, fallbackId, records++)
      return null
    },
    true,
    16 * 1024 * 1024,
    false,
    collector.drain
  )
  await collector.project((item) => {
    hash.update(JSON.stringify(item))
    messages++
  })
  await collector.close()
  process.stdout.write(
    `${JSON.stringify({
      milliseconds: performance.now() - started,
      nodeMaxRssBytes: process.resourceUsage().maxRSS * 1024,
      records,
      messages,
      consumedBytes: read.consumedBytes,
      sha256: hash.digest('hex')
    })}\n`
  )
} finally {
  await collector.close()
}
