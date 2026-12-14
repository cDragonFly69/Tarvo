const [url, key, concurrencyText] = process.argv.slice(2)
const concurrency = Number(concurrencyText)
const body = JSON.stringify({ model: 'gpt-6.3-astra', input: 'benchmark', stream: true })

async function oneRequest(index) {
  const started = performance.now()
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'user-agent': 'codex_cli_rs/0.177.4 benchmark',
      originator: 'codex_cli_rs',
      'session-id': `bench-${index}`,
      'thread-id': `bench-${index}`,
      'x-client-request-id': `bench-${index}`,
      'x-codex-window-id': `${index}:0`,
      'x-openai-internal-codex-responses-lite': 'true'
    },
    body
  })
  if (!response.ok) {
    throw new Error(`status ${response.status}: ${await response.text()}`)
  }
  const reader = response.body.getReader()
  let bytes = 0
  let chunks = 0
  let ttfb = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (chunks === 0) {
      ttfb = performance.now() - started
    }
    chunks += 1
    bytes += value.byteLength
  }
  return { ttfbMs: ttfb, totalMs: performance.now() - started, bytes, chunks }
}

const startedAll = performance.now()
const items = await Promise.all(
  Array.from({ length: concurrency }, (_, index) => oneRequest(index))
)
const wallMs = performance.now() - startedAll
process.stdout.write(
  `${JSON.stringify({
    concurrency,
    wallMs,
    bytesTotal: items.reduce((sum, item) => sum + item.bytes, 0),
    ttfbMs: items.map((item) => item.ttfbMs),
    totalMs: items.map((item) => item.totalMs),
    chunksPerRequest: items.map((item) => item.chunks)
  })}\n`
)
