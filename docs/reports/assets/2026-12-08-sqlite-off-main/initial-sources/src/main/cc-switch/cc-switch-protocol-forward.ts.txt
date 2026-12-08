import { once } from 'node:events'
import type { ServerResponse } from 'node:http'
import { ModelProtocolError } from './protocol/model-protocol-types'

const MAX_NATIVE_RESPONSE_BYTES = 32 * 1024 * 1024

/** Preserve native wire events and signatures when no protocol conversion is needed. */
export async function forwardNativeModelResponse(
  upstream: Response,
  response: ServerResponse,
  signal: AbortSignal
): Promise<void> {
  response.writeHead(upstream.status, {
    'content-type': upstream.headers.get('content-type') ?? 'application/json',
    'cache-control': 'no-store'
  })
  if (!upstream.body) {
    throw new ModelProtocolError('The model API returned an empty response.', 502)
  }
  const reader = upstream.body.getReader()
  let bytes = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      bytes += value.byteLength
      if (bytes > MAX_NATIVE_RESPONSE_BYTES) {
        throw new ModelProtocolError('The model API response exceeded its size limit.', 502)
      }
      if (!response.write(value)) {
        await once(response, 'drain', { signal })
      }
    }
    response.end()
  } finally {
    try {
      await reader.cancel()
    } finally {
      reader.releaseLock()
    }
  }
}
