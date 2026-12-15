import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createCcSwitchModelCatalog } from './cc-switch-model-catalog'

it('restores only verified model fields for the matching configuration after a failed refresh', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-catalog-'))
  try {
    const input = {
      app: 'codex' as const,
      providerId: `ccs-${'a'.repeat(64)}`,
      catalogRevision: 'b'.repeat(64)
    }
    const provider = {
      id: input.providerId,
      name: 'Synthetic',
      current: true,
      models: [],
      catalogRevision: input.catalogRevision
    }
    const source = {
      app: input.app,
      protocol: 'responses' as const,
      baseURL: 'https://never-request.invalid',
      key: randomUUID(),
      identity: input.catalogRevision,
      bearer: true
    }
    let response = Response.json({
      data: [{ id: 'gpt-private', effort: { supported_levels: ['high'] }, other: source.key }]
    })
    const open = () =>
      createCcSwitchModelCatalog(
        directory,
        async () => source,
        () => ({ fetch: async () => response, proxySession: () => null })
      )
    const service = open()
    const read = service.models(input)
    expect(service.models({ ...input, refresh: true })).toBe(read)
    await expect(read).resolves.toEqual([
      { id: 'gpt-private', label: 'gpt-private', reasoningLevels: ['high'] }
    ])
    response = Response.json({ data: [{ id: 'bad', display_name: source.key }] })
    await expect(service.models({ ...input, refresh: true })).rejects.toThrow('sensitive')
    const disk = await readFile(join(directory, 'v1.json'), 'utf8')
    expect(disk).not.toContain(source.key)
    expect(disk).not.toContain(source.baseURL)
    const restored = open()
    const [same, changed] = await restored.withSnapshots(
      Promise.resolve([provider, { ...provider, catalogRevision: 'c'.repeat(64) }])
    )
    expect(same?.catalogSnapshot?.models).toEqual([
      { id: 'gpt-private', label: 'gpt-private', reasoningLevels: ['high'] }
    ])
    expect(changed?.catalogSnapshot).toBeUndefined()
    await expect(restored.models({ ...input, catalogRevision: 'c'.repeat(64) })).rejects.toThrow(
      'configuration changed'
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
