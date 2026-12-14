import { createServer } from 'node:http'

const CHUNKS = 80
const INTERVAL_MS = 4
const DELTA_PAYLOAD = `data: ${JSON.stringify({
  type: 'response.output_text.delta',
  delta: 'x'.repeat(16384)
})}\n\n`
const COMPLETED_PAYLOAD = 'data: {"type":"response.completed"}\n\n'

const server = createServer((request, response) => {
  request.resume()
  request.on('end', () => {
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache'
    })
    response.flushHeaders()
    response.write(DELTA_PAYLOAD)
    let sent = 1
    const timer = setInterval(() => {
      if (response.destroyed) {
        clearInterval(timer)
        return
      }
      response.write(DELTA_PAYLOAD)
      sent += 1
      if (sent >= CHUNKS) {
        clearInterval(timer)
        response.end(COMPLETED_PAYLOAD)
      }
    }, INTERVAL_MS)
    response.on('close', () => clearInterval(timer))
  })
})

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`${JSON.stringify({ port: server.address().port })}\n`)
})
