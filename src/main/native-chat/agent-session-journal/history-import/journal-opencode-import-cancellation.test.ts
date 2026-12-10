import { afterEach, expect, it, vi } from 'vitest'
import { openCodeTranscriptDefaultDeps } from '../../transcript-history/opencode/transcript-opencode'
import type { OpenCodeTranscriptPage } from '../../transcript-history/opencode/transcript-opencode-sqlite-query'
import { prepareLegacyTranscriptImport } from './journal-legacy-import'

afterEach(() => {
  vi.restoreAllMocks()
})

function page(rowid: 1 | 2): OpenCodeTranscriptPage {
  const id = `opencode:${rowid}`
  return {
    items: [
      {
        rowid,
        fingerprint: id,
        message: {
          id,
          role: 'user',
          blocks: [{ type: 'text', text: id }],
          source: 'transcript',
          timestamp: rowid
        }
      }
    ],
    hasMore: rowid === 2,
    beforeMessageRowId: rowid
  }
}

it('stops an OpenCode import when its first page is cancelled', async () => {
  const controller = new AbortController()
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const readPage = vi
    .spyOn(openCodeTranscriptDefaultDeps, 'readPage')
    .mockImplementation(async ({ beforeMessageRowId }, signal) => {
      if (beforeMessageRowId !== undefined) {
        return page(1)
      }
      started.resolve()
      await release.promise
      signal?.throwIfAborted()
      return page(2)
    })
  const result = prepareLegacyTranscriptImport({
    agent: 'opencode',
    sessionId: 'history-fixture',
    options: { filePath: ':memory:', signal: controller.signal }
  })
  await started.promise
  controller.abort(new Error('import cancelled'))
  release.resolve()

  expect(await result).toEqual({ ok: false, error: 'import cancelled' })
  expect(readPage).toHaveBeenCalledTimes(1)
  expect(readPage.mock.calls[0]?.[1]).toBe(controller.signal)
})

it('imports both OpenCode2 pages in order when not cancelled', async () => {
  const readPage = vi
    .spyOn(openCodeTranscriptDefaultDeps, 'readPage')
    .mockImplementation(async ({ beforeMessageRowId }) =>
      page(beforeMessageRowId === undefined ? 2 : 1)
    )
  const result = await prepareLegacyTranscriptImport({
    agent: 'opencode2',
    sessionId: 'history-fixture',
    options: { filePath: ':memory:', signal: new AbortController().signal }
  })

  expect(result).toMatchObject({
    ok: true,
    items: [
      { identity: { agent: 'opencode2', recordId: 'opencode:1' } },
      { identity: { agent: 'opencode2', recordId: 'opencode:2' } }
    ]
  })
  expect(readPage.mock.calls.map(([request]) => request.beforeMessageRowId)).toEqual([undefined, 2])
})
