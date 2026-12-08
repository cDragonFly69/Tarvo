import { once } from 'node:events'
import type { ServerResponse } from 'node:http'
import type { CcSwitchReplaySession } from './cc-switch-replay-store'
import type { ModelProtocol, ModelRequest } from './protocol/model-protocol-types'
import { readModelStream } from './protocol/model-stream-read'
import { ModelStreamWriter } from './protocol/model-stream-write'

export async function translateModelResponse(
  upstream: Response,
  response: ServerResponse,
  request: ModelRequest,
  source: ModelProtocol,
  target: ModelProtocol,
  replay: CcSwitchReplaySession,
  signal: AbortSignal
): Promise<void> {
  const pending: string[] = []
  const writer = new ModelStreamWriter(
    request,
    target,
    (event, payload) => {
      if (request.stream) {
        pending.push(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
      }
    },
    replay.record
  )
  if (request.stream) {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  }
  const flush = async (): Promise<void> => {
    signal.throwIfAborted()
    for (const data of pending.splice(0)) {
      if (!response.write(data)) {
        await once(response, 'drain', { signal })
      }
    }
  }
  writer.start()
  for await (const delta of readModelStream(upstream, source)) {
    writer.consume(delta)
    await flush()
  }
  const result = writer.complete()
  await replay.flush()
  await flush()
  if (!request.stream) {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    response.end(JSON.stringify(result))
  } else {
    response.end()
  }
}
