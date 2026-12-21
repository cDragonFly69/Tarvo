// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readLocalImagePreview } from '@/components/editor/document-images/local-image-src-reader'
import { resetLocalImageCacheState } from '@/components/editor/document-images/local-image-src-cache'
import type { NativeChatMarkdownImageOwner } from './native-chat-markdown-image-owner'
import { NativeChatMarkdownImageOwnerContext } from './native-chat-markdown-image-owner'
import { NativeChatMarkdownImage } from './NativeChatMarkdownImage'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'

vi.mock('@/components/editor/document-images/local-image-src-reader', () => ({
  readLocalImagePreview: vi.fn()
}))
vi.mock('@/diagnostics/crash-reporting/crash-breadcrumb-recorder', () => ({
  recordRendererCrashBreadcrumb: vi.fn()
}))

const RUNTIME: RuntimeFileOperationArgs = {
  target: { kind: 'local' },
  worktreeId: 'workspace-1',
  worktreePath: '/workspace'
}

const OWNER: NativeChatMarkdownImageOwner = {
  fileLinkContext: {
    worktreeId: 'workspace-1',
    worktreePath: '/workspace',
    runtimeEnvironmentId: null,
    sourceTabId: 'tab-1'
  },
  runtimeContext: RUNTIME,
  isVisible: true,
  sessionId: 'session-1'
}

function renderImage(src: string, alt: string): void {
  render(
    <NativeChatMarkdownImageOwnerContext.Provider value={OWNER}>
      <NativeChatMarkdownImage src={src} alt={alt} />
    </NativeChatMarkdownImageOwnerContext.Provider>
  )
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
})

afterEach(() => {
  cleanup()
  resetLocalImageCacheState()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('NativeChatMarkdownImage lightbox', () => {
  it('opens the lightbox when a local file:// image is clicked', async () => {
    vi.mocked(readLocalImagePreview).mockResolvedValue({
      content: 'AAAA',
      isBinary: true,
      mimeType: 'image/png'
    })
    renderImage('file:///workspace/shot.png', 'shot.png')

    const trigger = await screen.findByRole('button', { name: 'View image: shot.png' })
    await waitFor(() => expect(trigger.querySelector('img')?.getAttribute('src')).toBeTruthy())
    const previewSrc = trigger.querySelector('img')?.getAttribute('src')
    fireEvent.click(trigger)

    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe(previewSrc)
    expect(dialog.querySelector('img')?.getAttribute('alt')).toBe('shot.png')
  })

  it('opens the lightbox when an inline data image is clicked', async () => {
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'
    renderImage(src, 'inline.png')

    fireEvent.click(await screen.findByRole('button', { name: 'View image: inline.png' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe(src)
    expect(dialog.querySelector('img')?.getAttribute('alt')).toBe('inline.png')
  })
})
