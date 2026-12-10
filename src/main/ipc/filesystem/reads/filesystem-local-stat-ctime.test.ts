// @tavro-isolated-worker -- Owns a synthetic filesystem IPC registration and workspace directory.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { PATH_ACCESS_DENIED_MESSAGE } from '../access/filesystem-auth'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'
import { registerFilesystemReadHandlers } from './filesystem-read-handlers'

type StatHandler = (event: unknown, args: { filePath: string }) => Promise<unknown>
const { handle } = vi.hoisted(() => ({
  handle: vi.fn<(channel: string, listener: StatHandler) => void>()
}))
vi.mock('electron', () => ({ ipcMain: { handle } }))

it('exposes change time only for a file admitted by the local stat handler', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-local-stat-'))
  const workspaceDir = join(root, 'workspace')
  const filePath = join(workspaceDir, 'fixture.txt')
  const outside = join(root, 'outside-workspace.txt')
  try {
    await mkdir(workspaceDir)
    await writeFile(filePath, 'allowed')
    await writeFile(outside, 'not admitted')
    const expected = await stat(filePath)
    const store = { getRepos: () => [], getSettings: () => ({ workspaceDir }) }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these Store readers serve this synthetic workspace authorization.
    const context = { store } as unknown as FilesystemHandlerContext
    registerFilesystemReadHandlers(context)
    const readStat = handle.mock.calls.find(([channel]) => channel === 'fs:stat')?.[1]
    assert(readStat)

    await expect(readStat({}, { filePath: outside })).rejects.toThrow(PATH_ACCESS_DENIED_MESSAGE)
    await expect(readStat({}, { filePath })).resolves.toEqual({
      size: expected.size,
      isDirectory: false,
      mtime: expected.mtimeMs,
      ctime: expected.ctimeMs
    })
  } finally {
    handle.mockClear()
    await rm(root, { recursive: true, force: true })
  }
})
