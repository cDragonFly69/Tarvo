import { PANEL_DESIGN_TOKEN_ALLOWLIST } from '../../plugins/frames/plugin-panel-design-tokens'
import { nativeChatVisualBootstrapScript } from './native-chat-visual-bootstrap'

/** Shared Electron-free sandbox document. Parse CSP before visual markup so later HTML cannot loosen it.
 * Allow pinned-CDN scripts/styles/fonts/images only; block fetch/sockets/frames/forms. Allowed-CDN requests can still carry data: disclosed accepted risk, not a no-egress guarantee. */

export const NATIVE_CHAT_VISUAL_CDN_ORIGINS = [
  'https://cdn.jsdelivr.net',
  'https://unpkg.com',
  'https://cdnjs.cloudflare.com',
  'https://esm.sh',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com'
] as const

const ASSET_SOURCES = `'unsafe-inline' data: blob: ${NATIVE_CHAT_VISUAL_CDN_ORIGINS.join(' ')}`
const MEDIA_SOURCES = `data: blob: ${NATIVE_CHAT_VISUAL_CDN_ORIGINS.join(' ')}`

// Set about:srcdoc base before CSP to keep #links inside the frame; subsequent base-uri none rejects visual-supplied overrides.
const INERT_BASE = '<base href="about:srcdoc">'

const POLICY_WITHOUT_BASE = [
  "default-src 'none'",
  `script-src ${ASSET_SOURCES}`,
  `style-src ${ASSET_SOURCES}`,
  `font-src ${MEDIA_SOURCES}`,
  `img-src ${MEDIA_SOURCES}`,
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "media-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'"
]

export const NATIVE_CHAT_VISUAL_CSP = [...POLICY_WITHOUT_BASE, "base-uri 'none'"].join('; ')

/** Mobile URL-less visual hosts must admit about: bases so inherited CSP permits the child’s about:srcdoc base.
 * The child’s own policy then rejects every other base; CSP cannot name that exact URL. */
export const NATIVE_CHAT_VISUAL_HOST_CSP = [...POLICY_WITHOUT_BASE, 'base-uri about:'].join('; ')

/** Frame names carry this prefix so the main process registers them before content runs. */
export const NATIVE_CHAT_VISUAL_FRAME_NAME_PREFIX = 'tavro-chat-visual:'

export const NATIVE_CHAT_VISUAL_SIZE_TYPE = 'tavro-visual-size'
export const NATIVE_CHAT_VISUAL_OPEN_LINK_TYPE = 'tavro-visual-open-link'
export const NATIVE_CHAT_VISUAL_THEME_TYPE = 'tavro-visual-theme'
export const NATIVE_CHAT_VISUAL_PING_TYPE = 'tavro-visual-ping'
export const NATIVE_CHAT_VISUAL_PONG_TYPE = 'tavro-visual-pong'
export const NATIVE_CHAT_VISUAL_READER_SCROLL_TYPE = 'tavro-visual-reader-scroll'
export const NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE = 'tavro-visual-open-image'
/** Visuals' own wait for an answer: at 1 s, a busy visual in WebKit answered too late. */
export const NATIVE_CHAT_VISUAL_PONG_TIMEOUT_MS = 5_000

export const NATIVE_CHAT_VISUAL_MIN_HEIGHT = 80
export const NATIVE_CHAT_VISUAL_MAX_HEIGHT = 2000
const MAX_LINK_LENGTH = 2048
/** Large enough for generated base64 screenshots while bounding renderer memory. */
export const NATIVE_CHAT_VISUAL_IMAGE_SRC_MAX_LENGTH = 16 * 1024 * 1024
const IMAGE_DATA_URL_PATTERN = /^data:image\/([a-z0-9.+-]+)((?:;[a-z0-9=+._-]+)*),(.+)$/i
const ALLOWED_IMAGE_SUBTYPES = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg+xml']

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) {
      return true
    }
  }
  return false
}

/** Accept only data:image or pinned-CDN https sources; anything else never reaches the host lightbox. */
export function isNativeChatVisualImageSrc(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false
  }
  const src = value.trim()
  if (src.length === 0 || src.length > NATIVE_CHAT_VISUAL_IMAGE_SRC_MAX_LENGTH) {
    return false
  }
  if (hasControlCharacter(src)) {
    return false
  }
  if (/^data:/i.test(src)) {
    const match = IMAGE_DATA_URL_PATTERN.exec(src)
    return (
      match !== null &&
      ALLOWED_IMAGE_SUBTYPES.includes((match[1] ?? '').toLowerCase()) &&
      (match[3] ?? '').length > 0
    )
  }
  try {
    const parsed = new URL(src)
    return (
      parsed.protocol === 'https:' &&
      (NATIVE_CHAT_VISUAL_CDN_ORIGINS as readonly string[]).includes(parsed.origin)
    )
  } catch {
    return false
  }
}

/** Theme variables a visual may style against: the plugin panel set plus the chart series. */
export const NATIVE_CHAT_VISUAL_THEME_TOKENS = [
  ...PANEL_DESIGN_TOKEN_ALLOWLIST,
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5'
] as const

export type NativeChatVisualTheme = {
  colorScheme: 'light' | 'dark'
  tokens: Readonly<Record<string, string>>
}

export const NATIVE_CHAT_VISUAL_GUEST_THEME_PUBLISH = 'nativeChat:publishVisualGuestTheme'
export const NATIVE_CHAT_VISUAL_GUEST_THEME_READ = 'nativeChat:readVisualGuestTheme'
export const NATIVE_CHAT_VISUAL_GUEST_THEME_UPDATE = 'nativeChat:visualGuestThemeChanged'

export type NativeChatVisualGuestTheme = { css: string; colorScheme: 'light' | 'dark' }

const TOKEN_NAME_PATTERN = /^--[a-z0-9-]+$/

/** Token values land inside a <style> block, so structural characters are stripped. */
function sanitizeTokenValue(value: string): string {
  return value.replaceAll(/[{}<>;\\]/g, '').trim()
}

export function nativeChatVisualThemeCss(theme: NativeChatVisualTheme): string {
  const declarations = [`color-scheme:${theme.colorScheme === 'dark' ? 'dark' : 'light'}`]
  for (const [name, value] of Object.entries(theme.tokens)) {
    const clean = sanitizeTokenValue(value)
    if (TOKEN_NAME_PATTERN.test(name) && clean.length > 0) {
      declarations.push(`${name}:${clean}`)
    }
  }
  return `:root{${declarations.join(';')}}`
}

// Grow frames to fit, hide their scrollbar and inherit the thread background; later visual CSS may override defaults.
function visualBaseCss(fitFrame: boolean): string {
  const scrollbars = fitFrame ? ';scrollbar-width:none}html::-webkit-scrollbar{display:none}' : '}'
  return `html{background:var(--background);color:var(--foreground);font-family:var(--font-sans);font-size:14px;line-height:1.5${scrollbars}body{margin:0}code,pre,kbd,samp{font-family:var(--font-mono)}`
}

const BASE_CSS = visualBaseCss(true)

/** Ordinary file guests share appearance, while retaining their scrolling and navigation. */
export function nativeChatVisualGuestTheme(
  theme: NativeChatVisualTheme
): NativeChatVisualGuestTheme {
  return {
    css: nativeChatVisualThemeCss(theme) + visualBaseCss(false),
    colorScheme: theme.colorScheme
  }
}

/** A fresh channel for one visual document. */
export function newNativeChatVisualChannel(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Build per-document srcdoc; unique channel tags every shell message so the host can reject other documents’ traffic. */
export function buildNativeChatVisualDocument(args: {
  html: string
  channel: string
  theme: NativeChatVisualTheme
}): string {
  const scheme = args.theme.colorScheme === 'dark' ? 'dark' : 'light'
  return `<!doctype html>
<html class="${scheme}">
<head>
<meta charset="utf-8">
${INERT_BASE}
<meta http-equiv="Content-Security-Policy" content="${NATIVE_CHAT_VISUAL_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style id="tavro-visual-theme">${nativeChatVisualThemeCss(args.theme)}</style>
<style>${BASE_CSS}</style>
<script>${nativeChatVisualBootstrapScript({
    channel: args.channel,
    size: NATIVE_CHAT_VISUAL_SIZE_TYPE,
    link: NATIVE_CHAT_VISUAL_OPEN_LINK_TYPE,
    theme: NATIVE_CHAT_VISUAL_THEME_TYPE,
    ping: NATIVE_CHAT_VISUAL_PING_TYPE,
    pong: NATIVE_CHAT_VISUAL_PONG_TYPE,
    scroll: NATIVE_CHAT_VISUAL_READER_SCROLL_TYPE,
    image: NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE,
    imageMaxLength: NATIVE_CHAT_VISUAL_IMAGE_SRC_MAX_LENGTH,
    imageSubtypes: ALLOWED_IMAGE_SUBTYPES,
    imageOrigins: NATIVE_CHAT_VISUAL_CDN_ORIGINS
  })}</script>
</head>
${args.html}`
}

export type NativeChatVisualFrameMessage =
  | { kind: 'size'; height: number }
  | { kind: 'open-link'; url: string }
  | { kind: 'open-image'; src: string }
  /** Uncancelled input; the host checks whether the transcript actually moved. */
  | { kind: 'reader-scroll'; input: 'wheel'; deltaY: number }
  | { kind: 'reader-scroll'; input: 'touch' }

/** A message from a visual's shell, validated; null for anything else. */
export function readNativeChatVisualFrameMessage(
  data: unknown,
  channel: string
): NativeChatVisualFrameMessage | null {
  if (typeof data !== 'object' || data === null) {
    return null
  }
  if (!('channel' in data) || data.channel !== channel || !('type' in data)) {
    return null
  }
  if (data.type === NATIVE_CHAT_VISUAL_SIZE_TYPE) {
    const height = 'height' in data ? data.height : undefined
    return typeof height === 'number' && Number.isFinite(height) && height > 0
      ? { kind: 'size', height }
      : null
  }
  if (data.type === NATIVE_CHAT_VISUAL_READER_SCROLL_TYPE) {
    const input = 'input' in data ? data.input : undefined
    if (input === 'touch') {
      return { kind: 'reader-scroll', input }
    }
    const deltaY = 'deltaY' in data ? data.deltaY : undefined
    return input === 'wheel' &&
      typeof deltaY === 'number' &&
      Number.isFinite(deltaY) &&
      deltaY !== 0
      ? { kind: 'reader-scroll', input, deltaY }
      : null
  }
  if (data.type === NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE) {
    const src = 'src' in data ? data.src : undefined
    if (typeof src !== 'string') {
      return null
    }
    const trimmed = src.trim()
    return isNativeChatVisualImageSrc(trimmed) ? { kind: 'open-image', src: trimmed } : null
  }
  if (data.type === NATIVE_CHAT_VISUAL_OPEN_LINK_TYPE) {
    const url = 'url' in data ? data.url : undefined
    if (typeof url !== 'string' || url.length > MAX_LINK_LENGTH) {
      return null
    }
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
        ? { kind: 'open-link', url: parsed.href }
        : null
    } catch {
      return null
    }
  }
  return null
}

/** The ping id a visual's shell answered on `channel`, or null for anything else. */
export function readNativeChatVisualPong(data: unknown, channel: string): number | null {
  if (typeof data !== 'object' || data === null || !('channel' in data) || !('type' in data)) {
    return null
  }
  if (data.channel !== channel || data.type !== NATIVE_CHAT_VISUAL_PONG_TYPE) {
    return null
  }
  const id = 'id' in data ? data.id : undefined
  return typeof id === 'number' && Number.isSafeInteger(id) ? id : null
}

export function clampNativeChatVisualHeight(
  height: number,
  maxHeight = NATIVE_CHAT_VISUAL_MAX_HEIGHT
): number {
  return Math.min(
    Math.max(NATIVE_CHAT_VISUAL_MIN_HEIGHT, maxHeight),
    Math.max(NATIVE_CHAT_VISUAL_MIN_HEIGHT, Math.round(height))
  )
}

export function nativeChatVisualPingMessage(
  id: number,
  channel: string
): { type: string; channel: string; id: number } {
  return { type: NATIVE_CHAT_VISUAL_PING_TYPE, channel, id }
}

export function nativeChatVisualThemeMessage(
  theme: NativeChatVisualTheme,
  channel: string
): { type: string; channel: string; css: string; colorScheme: 'light' | 'dark' } {
  return {
    type: NATIVE_CHAT_VISUAL_THEME_TYPE,
    channel,
    css: nativeChatVisualThemeCss(theme),
    colorScheme: theme.colorScheme
  }
}
