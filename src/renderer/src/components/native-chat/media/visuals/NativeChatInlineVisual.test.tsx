// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  NATIVE_CHAT_VISUAL_FRAME_NAME_PREFIX,
  NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE
} from '../../../../../../shared/native-chat/visuals/native-chat-visual-shell'
import type { NativeChatVisualOwner } from './native-chat-visual-owner'

vi.mock('@/components/artifacts/ArtifactPublishButton', () => ({
  ArtifactPublishButton: () => null
}))

const visualDocument = {
  revision: 'rev-1',
  path: '/workspace/charts/summary.html',
  html: '<main><h1>Summary</h1><img src="data:image/png;base64,AAAA" alt="chart"></main>'
}

vi.mock('./use-native-chat-visual-document', () => ({
  useNativeChatVisualDocument: () => ({ status: 'ready' as const, document: visualDocument })
}))

import { NativeChatInlineVisual } from './NativeChatInlineVisual'

const OWNER: NativeChatVisualOwner = {
  target: { kind: 'local' },
  sessionId: 'session-1',
  worktreeId: 'worktree-1'
}

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'
const fakeContentWindow = { postMessage: vi.fn() }
let originalContentWindow: PropertyDescriptor | undefined

function renderVisual(): HTMLElement {
  const view = render(
    <TooltipProvider>
      <NativeChatInlineVisual owner={OWNER} file="summary.html" title="Summary chart" />
    </TooltipProvider>
  )
  return view.container
}

function dispatchFrameMessage(channel: string, data: Record<string, unknown>): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel, ...data },
        source: fakeContentWindow as unknown as Window
      })
    )
  })
}

function inlineChannel(container: HTMLElement): string {
  const iframe = container.querySelector('iframe')
  const name = iframe?.getAttribute('name') ?? ''
  if (!name.startsWith(NATIVE_CHAT_VISUAL_FRAME_NAME_PREFIX)) {
    throw new Error('expected an inline visual frame')
  }
  return name.slice(NATIVE_CHAT_VISUAL_FRAME_NAME_PREFIX.length)
}

beforeEach(() => {
  // No observer: the visual counts as near the viewport and renders immediately.
  vi.stubGlobal('IntersectionObserver', undefined)
  originalContentWindow = Object.getOwnPropertyDescriptor(
    HTMLIFrameElement.prototype,
    'contentWindow'
  )
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get: () => fakeContentWindow
  })
})

afterEach(() => {
  cleanup()
  if (originalContentWindow) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', originalContentWindow)
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('NativeChatInlineVisual preview and lightbox', () => {
  it('opens the large preview dialog and closes it with Escape', async () => {
    const container = renderVisual()
    await screen.findByRole('button', { name: 'Zoom preview' })

    fireEvent.click(screen.getByRole('button', { name: 'Zoom preview' }))

    const dialog = screen.getByRole('dialog')
    expect(dialog.hasAttribute('data-native-chat-visual-preview-dialog')).toBe(true)
    const preview = dialog.querySelector('[data-native-chat-visual-preview]')
    const previewFrame = preview?.querySelector('iframe')
    expect(previewFrame).toBeTruthy()
    expect(previewFrame?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(previewFrame?.getAttribute('title')).toBe('Summary chart')
    expect(container.querySelector('iframe')).toBeTruthy()

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens the native image lightbox from a trusted iframe image-click message', async () => {
    const container = renderVisual()
    await screen.findByRole('button', { name: 'Zoom preview' })
    const channel = inlineChannel(container)

    dispatchFrameMessage(channel, { type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE, src: PNG_DATA_URL })

    const dialogs = screen.getAllByRole('dialog')
    const lightbox = dialogs.at(-1)
    expect(lightbox).toBeTruthy()
    const image = lightbox?.querySelector('img')
    expect(image?.getAttribute('src')).toBe(PNG_DATA_URL)
    expect(image?.getAttribute('alt')).toBe('Image')
    expect(lightbox?.querySelector('[aria-label="Close"]')).toBeTruthy()

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it.each([
    'javascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'https://evil.example/tracker.png',
    'file:///tmp/private.png'
  ])('rejects unsafe iframe image source %s', async (src) => {
    const container = renderVisual()
    await screen.findByRole('button', { name: 'Zoom preview' })
    const channel = inlineChannel(container)

    dispatchFrameMessage(channel, { type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE, src })

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ignores image messages from another frame or channel', async () => {
    const container = renderVisual()
    await screen.findByRole('button', { name: 'Zoom preview' })
    const channel = inlineChannel(container)

    dispatchFrameMessage('wrong-channel', {
      type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE,
      src: PNG_DATA_URL
    })
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            channel,
            type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE,
            src: PNG_DATA_URL
          },
          source: {} as unknown as Window
        })
      )
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
