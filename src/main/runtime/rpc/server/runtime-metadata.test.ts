import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  getLegacyRuntimeMetadataPaths,
  getRuntimeMetadataPath,
  type RuntimeMetadata
} from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import {
  clearRuntimeMetadataIfOwned,
  readRuntimeMetadataAsync,
  writeRuntimeMetadata
} from './runtime-metadata'

const temporaryRoots: string[] = []

function createUserDataPath(): string {
  const path = mkdtempSync(join(tmpdir(), 'tavro-runtime-metadata-'))
  temporaryRoots.push(path)
  return path
}

const metadata: RuntimeMetadata = {
  runtimeId: 'runtime-tavro',
  pid: 42,
  transports: [{ kind: 'unix', endpoint: '/tmp/tavro-runtime.sock' }],
  authToken: 'fixture-token',
  startedAt: 1
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('runtime metadata identity migration', () => {
  it('publishes the Tavro filename and a legacy reader alias', async () => {
    const userDataPath = createUserDataPath()
    writeRuntimeMetadata(userDataPath, metadata)

    expect(JSON.parse(readFileSync(getRuntimeMetadataPath(userDataPath), 'utf8'))).toEqual(metadata)
    expect(
      getLegacyRuntimeMetadataPaths(userDataPath).map((path) =>
        JSON.parse(readFileSync(path, 'utf8'))
      )
    ).toEqual([metadata])
    expect(await readRuntimeMetadataAsync(userDataPath)).toEqual(metadata)

    clearRuntimeMetadataIfOwned(userDataPath, metadata.pid, metadata.runtimeId)

    expect(existsSync(getRuntimeMetadataPath(userDataPath))).toBe(false)
    expect(getLegacyRuntimeMetadataPaths(userDataPath).every((path) => !existsSync(path))).toBe(
      true
    )
  })

  it('reads the old filename during the rename window', async () => {
    const userDataPath = createUserDataPath()
    const [legacyPath] = getLegacyRuntimeMetadataPaths(userDataPath)
    if (!legacyPath) {
      throw new Error('Expected a legacy runtime metadata filename')
    }
    writeFileSync(legacyPath, JSON.stringify(metadata))

    expect(await readRuntimeMetadataAsync(userDataPath)).toEqual(metadata)
  })

  it('never revives stale legacy metadata when the current file is malformed or unreadable', async () => {
    const userDataPath = createUserDataPath()
    const currentPath = getRuntimeMetadataPath(userDataPath)
    for (const legacyPath of getLegacyRuntimeMetadataPaths(userDataPath)) {
      writeFileSync(legacyPath, JSON.stringify(metadata))
    }
    writeFileSync(currentPath, '{')
    await expect(readRuntimeMetadataAsync(userDataPath)).rejects.toBeInstanceOf(SyntaxError)
    rmSync(currentPath)
    mkdirSync(currentPath)
    await expect(readRuntimeMetadataAsync(userDataPath)).rejects.toThrow()
  })

  it('returns null after both discovery filenames disappear', async () => {
    const userDataPath = createUserDataPath()
    expect(await readRuntimeMetadataAsync(userDataPath)).toBeNull()
    clearRuntimeMetadataIfOwned(userDataPath, metadata.pid, metadata.runtimeId)
  })

  it('clears only the matching legacy file when the Tavro file belongs to a replacement runtime', () => {
    const userDataPath = createUserDataPath()
    const currentPath = getRuntimeMetadataPath(userDataPath)
    const [legacyPath] = getLegacyRuntimeMetadataPaths(userDataPath)
    if (!legacyPath) {
      throw new Error('Expected a legacy runtime metadata filename')
    }
    writeFileSync(currentPath, JSON.stringify({ ...metadata, pid: 73, runtimeId: 'replacement' }))
    writeFileSync(legacyPath, JSON.stringify(metadata))

    clearRuntimeMetadataIfOwned(userDataPath, metadata.pid, metadata.runtimeId)

    expect(existsSync(currentPath)).toBe(true)
    expect(existsSync(legacyPath)).toBe(false)
  })

  it('clears only the matching Tavro file when the legacy file belongs to another runtime', () => {
    const userDataPath = createUserDataPath()
    const currentPath = getRuntimeMetadataPath(userDataPath)
    const [legacyPath] = getLegacyRuntimeMetadataPaths(userDataPath)
    if (!legacyPath) {
      throw new Error('Expected a legacy runtime metadata filename')
    }
    writeFileSync(currentPath, JSON.stringify(metadata))
    writeFileSync(legacyPath, JSON.stringify({ ...metadata, pid: 73, runtimeId: 'replacement' }))

    clearRuntimeMetadataIfOwned(userDataPath, metadata.pid, metadata.runtimeId)

    expect(existsSync(currentPath)).toBe(false)
    expect(existsSync(legacyPath)).toBe(true)
  })
})
