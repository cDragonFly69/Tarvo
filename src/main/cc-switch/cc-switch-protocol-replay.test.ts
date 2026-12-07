import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { CcSwitchProtocolBridge } from './cc-switch-protocol-bridge'
import { CcSwitchReplayStore } from './cc-switch-replay-store'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import { protocolObject, protocolText, type JsonObject } from './protocol/model-protocol-types'

const directories: string[] = []
const bridges: CcSwitchProtocolBridge[] = []
const provider: ResolvedCcSwitchProvider = {
  authentication: 'api',
  app: 'codex',
  providerId: 'fixture',
  name: 'Fixture',
  baseURL: 'https://fixture.invalid',
  model: 'm',
  protocol: 'anthropic',
  key: 'source-key',
  bearer: false,
  identity: 'fixture',
  endpointIdentity: 'fixture',
  reasoningLevels: []
}
const thinking = { type: 'thinking', thinking: 'Read file', signature: 'provider-signed-thinking' }

afterEach(async () => {
  for (const bridge of bridges.splice(0)) {
    await bridge.close()
  }
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

async function directory() {
  const path = await mkdtemp(join(tmpdir(), 'tavro-bridge-replay-'))
  directories.push(path)
  return path
}

async function start(root: string, seen: JsonObject[]) {
  const bridge = new CcSwitchProtocolBridge(
    () => ({
      proxySession: () => null,
      fetch: async (_url, init) => {
        seen.push(protocolObject(JSON.parse(protocolText(init?.body))))
        return Response.json({ content: [thinking], stop_reason: 'end_turn' })
      }
    }),
    new CcSwitchReplayStore(() => root)
  )
  bridges.push(bridge)
  await bridge.start()
  return { bridge, endpoint: bridge.register(provider) }
}

async function send(endpoint: { baseURL: string; key: string }, body: JsonObject) {
  return fetch(`${endpoint.baseURL}/responses`, {
    method: 'POST',
    headers: { authorization: `Bearer ${endpoint.key}` },
    body: JSON.stringify({ model: 'm', input: [], ...body })
  })
}

it('keeps signed reasoning recoverable after bridge restart and refuses replay in another model before contacting the provider', async () => {
  const root = await directory()
  const seen: JsonObject[] = []
  const first = await start(root, seen)
  const response = await send(first.endpoint, {})
  expect(response.status).toBe(200)
  const result = await response.json()
  const input = result.output
  expect(JSON.stringify(input)).not.toContain(thinking.signature)
  await first.bridge.close()
  const restarted = await start(root, seen)
  const replayed = await send(restarted.endpoint, { input })
  expect(replayed.status).toBe(200)
  await replayed.text()
  expect(seen[1]!.messages).toEqual([{ role: 'assistant', content: [thinking] }])
  const refused = await send(restarted.endpoint, { input, model: 'another-model' })
  expect(refused.status).toBe(400)
  expect(await refused.text()).toContain('unavailable')
  expect(seen).toHaveLength(2)
})

it('never publishes a success terminal or signed reference when replay storage cannot be persisted', async () => {
  const root = join(await directory(), 'blocked')
  await writeFile(root, 'not a directory')
  const { endpoint } = await start(root, [])
  const response = await send(endpoint, { stream: true })
  const stream = await response.text()
  expect(stream).toContain('response.reasoning_summary_text.delta')
  expect(stream).toContain('event: error')
  expect(stream).not.toContain('event: response.completed')
  expect(stream).not.toContain('event: response.output_item.done')
  const json = await send(endpoint, {})
  expect(json.status).toBe(502)
  expect(await json.text()).not.toContain('"output"')
})
