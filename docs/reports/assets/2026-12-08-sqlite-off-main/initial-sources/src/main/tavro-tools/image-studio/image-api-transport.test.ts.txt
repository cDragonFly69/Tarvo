import { expect, test } from 'vitest'
import { imageApiEndpoint, runApiStudioImage } from './image-api-transport'

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM/0AAAAASUVORK5CYII='
const config = {
  name: 'test',
  baseUrl: 'https://images.example.test/v1',
  key: 'synthetic-secret',
  model: 'image-model',
  format: 'gpt-image' as const
}

test('image transport requires safe endpoints and keeps credentials out of error responses', async () => {
  expect(imageApiEndpoint('http://127.0.0.1:4321/v1')).toBe(
    'http://127.0.0.1:4321/v1/images/generations'
  )
  for (const url of [
    'http://images.example.test/v1',
    'https://user:pass@example.test',
    'https://example.test/v1?key=abc',
    'https://example.test/v1/images/generations'
  ]) {
    expect(() => imageApiEndpoint(url)).toThrow()
  }
  for (const [status, state] of [
    [401, 'failed'],
    [429, 'failed'],
    [503, 'unconfirmed']
  ] as const) {
    const result = await runApiStudioImage(
      async () => new Response(config.key, { status }),
      config,
      'portrait',
      new AbortController().signal
    )
    expect(result.state).toBe(state)
    expect(JSON.stringify(result)).not.toContain(config.key)
  }
  const broken = await runApiStudioImage(
    async () => {
      throw new Error(config.key)
    },
    config,
    'portrait',
    new AbortController().signal
  )
  expect(broken.state).toBe('unconfirmed')
  expect(JSON.stringify(broken)).not.toContain(config.key)
})

test('only one bounded, verified raster image is accepted; URL responses are never fetched', async () => {
  const input = { data: [{ b64_json: png }] }
  const result = await runApiStudioImage(
    async () => Response.json(input),
    config,
    'portrait',
    new AbortController().signal
  )
  expect(result).toEqual({
    state: 'completed',
    mime: 'image/png',
    bytes: Buffer.from(png, 'base64')
  })
  for (const data of [
    { data: [{ url: 'http://169.254.169.254/credentials' }] },
    { data: [{ b64_json: 'PHN2Zz48L3N2Zz4=' }] },
    { data: [{ b64_json: png }, { b64_json: png }] },
    { data: [{ b64_json: `${png}!!!` }] }
  ]) {
    let calls = 0
    const response = await runApiStudioImage(
      async () => {
        calls++
        return Response.json(data)
      },
      config,
      'portrait',
      new AbortController().signal
    )
    expect(response.state).toBe('unconfirmed')
    expect(calls).toBe(1)
  }
  const oversized = await runApiStudioImage(
    async () => new Response('{}', { headers: { 'content-length': '999999999' } }),
    config,
    'portrait',
    new AbortController().signal
  )
  expect(oversized.state).toBe('unconfirmed')
})

test('cancellation after dispatch stays unconfirmed and never resubmits', async () => {
  const controller = new AbortController()
  let calls = 0
  const result = await runApiStudioImage(
    async (_url, init) => {
      calls++
      expect(init?.redirect).toBe('error')
      controller.abort()
      init?.signal?.throwIfAborted()
      return Response.json({ data: [{ b64_json: png }] })
    },
    config,
    'portrait',
    controller.signal
  )
  expect(result.state).toBe('unconfirmed')
  expect(calls).toBe(1)
  const before = await runApiStudioImage(
    async () => {
      throw new Error('must not dispatch')
    },
    config,
    'portrait',
    controller.signal
  )
  expect(before.state).toBe('cancelled')
})

test('multi-megabyte base64 does not overflow the validation stack', async () => {
  const bytes = Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(4 * 1024 * 1024)])
  const result = await runApiStudioImage(
    async () => Response.json({ data: [{ b64_json: bytes.toString('base64') }] }),
    config,
    'large raster',
    new AbortController().signal
  )
  expect(result.state).toBe('completed')
})
