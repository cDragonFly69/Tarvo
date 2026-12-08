import { chmod, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CcSwitchReplayStore, MAX_MODEL_REPLAY_BYTES } from './cc-switch-replay-store'

const directories: string[] = []
const route = { app: 'claude' as const, endpointIdentity: 'fixture-endpoint' }
const token = `tavro_replay_${'a'.repeat(32)}`
const replay = {
  protocol: 'responses' as const,
  item: {
    id: 'rs_provider',
    type: 'reasoning',
    summary: [],
    encrypted_content: 'provider-encrypted-content'
  }
}
const history = {
  messages: [{ role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: token }] }]
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

async function fixture() {
  const temporary = await mkdtemp(join(tmpdir(), 'tavro-reasoning-'))
  directories.push(temporary)
  const root = join(temporary, 'replay')
  const store = new CcSwitchReplayStore(() => root)
  const session = await store.prepare(route, 'model', {}, 'anthropic')
  session.record(token, replay)
  await session.flush()
  const names = await readdir(root)
  return { root, temporary, file: join(root, names[0]!, `${token}.json`) }
}

describe('durable scoped reasoning state', () => {
  it('restores across process instances while isolating the model, endpoint and client', async () => {
    const { root, file } = await fixture()
    const restored = new CcSwitchReplayStore(() => root)
    const session = await restored.prepare(route, 'model', history, 'anthropic')
    expect(session.resolve(token)).toEqual(replay)
    for (const [otherRoute, model] of [
      [route, 'other-model'],
      [{ ...route, endpointIdentity: 'other-endpoint' }, 'model'],
      [{ ...route, app: 'codex' as const }, 'model']
    ] as const) {
      await expect(restored.prepare(otherRoute, model, history, 'anthropic')).rejects.toThrow(
        'unavailable'
      )
    }
    const stored = await readFile(file, 'utf8')
    expect(stored).not.toContain('fixture-endpoint')
    expect(stored).not.toContain('"model"')
    if (process.platform !== 'win32') {
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      expect((await stat(file)).mode & 0o777).toBe(0o600)
    }
  })

  it('rejects forged references, corrupt files and overlarge state without replacing valid data', async () => {
    const { root, file } = await fixture()
    const store = new CcSwitchReplayStore(() => root)
    await expect(
      store.prepare(
        route,
        'model',
        { input: [{ type: 'reasoning', id: 'tavro_replay_../../outside' }] },
        'responses'
      )
    ).rejects.toThrow('Invalid')
    const session = await store.prepare(route, 'model', {}, 'anthropic')
    expect(() =>
      session.record(token, { protocol: 'summary', text: 'x'.repeat(MAX_MODEL_REPLAY_BYTES) })
    ).toThrow('storage limit')
    await session.flush()
    expect((await store.prepare(route, 'model', history, 'anthropic')).resolve(token)).toEqual(
      replay
    )
    const stored = JSON.parse(await readFile(file, 'utf8'))
    await writeFile(file, JSON.stringify({ ...stored, scope: 'forged' }))
    await expect(store.prepare(route, 'model', history, 'anthropic')).rejects.toThrow(
      'does not match'
    )
    await writeFile(file, 'x'.repeat(MAX_MODEL_REPLAY_BYTES + 1))
    await expect(store.prepare(route, 'model', history, 'anthropic')).rejects.toThrow('too large')
  })

  it.skipIf(process.platform === 'win32')(
    'refuses symlinks, broad permissions and redirected storage roots',
    async () => {
      const { root, temporary, file } = await fixture()
      const store = new CcSwitchReplayStore(() => root)
      await chmod(file, 0o644)
      await expect(store.prepare(route, 'model', history, 'anthropic')).rejects.toThrow(
        'unsafe file permissions'
      )
      const outside = join(temporary, 'outside.json')
      await writeFile(outside, 'unchanged', { mode: 0o600 })
      await rm(file)
      await symlink(outside, file)
      await expect(store.prepare(route, 'model', history, 'anthropic')).rejects.toThrow()
      const session = await store.prepare(route, 'model', {}, 'anthropic')
      session.record(token, replay)
      await expect(session.flush()).rejects.toThrow()
      expect(await readFile(outside, 'utf8')).toBe('unchanged')
      const linkedRoot = join(temporary, 'linked-root')
      await symlink(root, linkedRoot, 'dir')
      const linked = await new CcSwitchReplayStore(() => linkedRoot).prepare(
        route,
        'model',
        {},
        'anthropic'
      )
      linked.record(token, replay)
      await expect(linked.flush()).rejects.toThrow()
    }
  )
})
