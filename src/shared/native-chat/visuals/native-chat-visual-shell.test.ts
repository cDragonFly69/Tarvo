import { Window } from 'happy-dom'
import { describe, expect, it } from 'vitest'
import {
  NATIVE_CHAT_VISUAL_IMAGE_SRC_MAX_LENGTH,
  NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE,
  buildNativeChatVisualDocument,
  isNativeChatVisualImageSrc,
  nativeChatVisualThemeMessage,
  readNativeChatVisualFrameMessage
} from './native-chat-visual-shell'

const CHANNEL = 'visual-channel'
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'
const SVG_DATA_URL =
  'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E'
const CDN_IMAGE = 'https://cdn.jsdelivr.net/npm/chart.png'

describe('visual image source validation', () => {
  it.each([PNG_DATA_URL, SVG_DATA_URL, CDN_IMAGE])('accepts %s', (src) => {
    expect(isNativeChatVisualImageSrc(src)).toBe(true)
    expect(
      readNativeChatVisualFrameMessage(
        { channel: CHANNEL, type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE, src },
        CHANNEL
      )
    ).toEqual({ kind: 'open-image', src })
  })

  it.each([
    'javascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'data:image/png;base64,',
    'data:image/png',
    'file:///tmp/secret.png',
    'http://cdn.jsdelivr.net/npm/chart.png',
    'https://evil.example/chart.png',
    'blob:https://example.com/1',
    'about:srcdoc',
    '',
    'data:image/png;base64,AAAA\n<script>',
    null,
    42
  ])('rejects unsafe source %o', (src) => {
    expect(isNativeChatVisualImageSrc(src)).toBe(false)
    expect(
      readNativeChatVisualFrameMessage(
        { channel: CHANNEL, type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE, src },
        CHANNEL
      )
    ).toBeNull()
  })

  it('rejects over-long payloads and wrong channels or types', () => {
    const oversized = `data:image/png;base64,${'A'.repeat(NATIVE_CHAT_VISUAL_IMAGE_SRC_MAX_LENGTH)}`
    expect(isNativeChatVisualImageSrc(oversized)).toBe(false)
    expect(
      readNativeChatVisualFrameMessage(
        { channel: 'other', type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE, src: PNG_DATA_URL },
        CHANNEL
      )
    ).toBeNull()
    expect(
      readNativeChatVisualFrameMessage(
        { channel: CHANNEL, type: 'tavro-visual-size', height: 100 },
        CHANNEL
      )
    ).toEqual({ kind: 'size', height: 100 })
  })
})

function runBootstrap(html: string): { window: Window; posted: unknown[] } {
  const document = buildNativeChatVisualDocument({
    html,
    channel: CHANNEL,
    theme: { colorScheme: 'light', tokens: {} }
  })
  const script = /<script>([\s\S]*?)<\/script>/.exec(document)?.[1]
  if (!script) {
    throw new Error('expected the bootstrap script')
  }
  const window = new Window({ url: 'about:srcdoc' })
  const posted: unknown[] = []
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage: (message: unknown) => posted.push(message) }
  })
  window.document.body.innerHTML = html
  window.eval(script)
  return { window, posted }
}

function trustedClick(
  window: Window,
  element: { dispatchEvent(event: unknown): boolean }
): { defaultPrevented: boolean } {
  const event = new window.MouseEvent('click', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'isTrusted', { value: true })
  element.dispatchEvent(event)
  return event as unknown as { defaultPrevented: boolean }
}

describe('visual document shell', () => {
  it('forwards trusted clicks on safe inline images and drops unsafe or non-image clicks', () => {
    const { window, posted } = runBootstrap(
      '<p>text</p><img id="safe" src="data:image/png;base64,AAAA"><img id="unsafe" src="javascript:alert(1)">'
    )
    const safe = window.document.getElementById('safe')
    const unsafe = window.document.getElementById('unsafe')
    const paragraph = window.document.querySelector('p')
    if (!safe || !unsafe || !paragraph) {
      throw new Error('expected visual elements')
    }

    trustedClick(window, paragraph)
    trustedClick(window, unsafe)
    expect(posted).toEqual([])

    const click = trustedClick(window, safe)
    expect(click.defaultPrevented).toBe(true)
    expect(posted).toEqual([
      {
        type: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE,
        channel: CHANNEL,
        src: 'data:image/png;base64,AAAA'
      }
    ])
  })

  it('builds a sandboxed document that forwards safe image clicks only', () => {
    const document = buildNativeChatVisualDocument({
      html: '<p>preview</p>',
      channel: CHANNEL,
      theme: { colorScheme: 'light', tokens: {} }
    })
    expect(document).toContain('tavro-visual-open-image')
    expect(document).toContain('isSafeImageSrc')
    expect(document).toContain("closest('img')")
    expect(document).toContain('Content-Security-Policy')
    expect(document).not.toContain('allow-same-origin')
    expect(
      nativeChatVisualThemeMessage({ colorScheme: 'dark', tokens: {} }, CHANNEL)
    ).toMatchObject({
      type: 'tavro-visual-theme',
      channel: CHANNEL,
      colorScheme: 'dark'
    })
  })
})
