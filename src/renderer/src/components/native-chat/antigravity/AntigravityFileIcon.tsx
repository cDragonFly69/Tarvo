import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { cn } from '@/lib/class-names'
import type { NativeChatToolIconName } from '../../../../../shared/native-chat/tools/native-chat-tool-icon'

function extractExtension(filePath: string | null | undefined): string {
  if (!filePath) {
    return ''
  }
  const clean = filePath.split(/[?#]/)[0] ?? filePath
  const lastDot = clean.lastIndexOf('.')
  return lastDot > 0 ? clean.slice(lastDot + 1).toLowerCase() : ''
}

function fileExtensionColorVar(ext: string): string {
  switch (ext) {
    case 'tsx':
    case 'jsx':
    case 'go':
      return 'text-[var(--ag-file-react)]'
    case 'ts':
    case 'mts':
    case 'cts':
    case 'py':
      return 'text-[var(--ag-file-ts)]'
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'text-[var(--ag-file-js)]'
    case 'json':
    case 'yaml':
    case 'yml':
    case 'toml':
      return 'text-[var(--ag-file-json)]'
    case 'md':
    case 'mdx':
    case 'txt':
      return 'text-[var(--ag-file-md)]'
    case 'css':
    case 'scss':
    case 'less':
      return 'text-[var(--ag-file-css)]'
    case 'html':
    case 'htm':
    case 'xml':
    case 'svg':
    case 'rs':
      return 'text-[var(--ag-file-markup)]'
    case 'sh':
    case 'zsh':
    case 'bash':
    case 'vue':
      return 'text-[var(--ag-file-shell)]'
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'gif':
      return 'text-[var(--ag-file-media)]'
    default:
      return 'text-[var(--ag-accent)]'
  }
}

export function LanguageBrandGlyph({ ext }: { ext: string }): React.JSX.Element | null {
  switch (ext) {
    case 'tsx':
    case 'jsx':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <circle cx="8" cy="8" r="1.45" fill="currentColor" />
          <ellipse cx="8" cy="8" rx="6.2" ry="2.45" stroke="currentColor" strokeWidth="1.15" />
          <ellipse
            cx="8"
            cy="8"
            rx="6.2"
            ry="2.45"
            stroke="currentColor"
            strokeWidth="1.15"
            transform="rotate(60 8 8)"
          />
          <ellipse
            cx="8"
            cy="8"
            rx="6.2"
            ry="2.45"
            stroke="currentColor"
            strokeWidth="1.15"
            transform="rotate(120 8 8)"
          />
        </svg>
      )
    case 'md':
    case 'mdx':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="M1.75 11.5V4.5h1.55l2.15 2.9 2.15-2.9h1.55v7H7.6V7.1l-2.15 2.85L3.3 7.1v4.4H1.75Z"
            fill="currentColor"
          />
          <path
            d="M12.25 4.75v4.65m0 0-1.6-1.6m1.6 1.6 1.6-1.6"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'ts':
    case 'mts':
    case 'cts':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <rect
            x="1.5"
            y="1.5"
            width="13"
            height="13"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.25"
          />
          <path
            d="M4.2 6.2h4.2M6.3 6.2v5.3m5.6-4.4c-.35-.6-.95-.9-1.65-.9-.9 0-1.55.45-1.55 1.15 0 .75.6 1.05 1.5 1.3.95.25 1.65.55 1.65 1.45 0 .9-.75 1.45-1.8 1.45-.85 0-1.55-.35-1.95-1"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'js':
    case 'mjs':
    case 'cjs':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <rect
            x="1.5"
            y="1.5"
            width="13"
            height="13"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.25"
          />
          <path
            d="M6.7 6v4.1c0 .9-.45 1.4-1.25 1.4-.55 0-1-.25-1.25-.7m7.65-3.7c-.35-.6-.9-.9-1.55-.9-.85 0-1.45.45-1.45 1.15 0 .7.55 1 1.4 1.25.95.25 1.6.55 1.6 1.45 0 .9-.7 1.45-1.7 1.45-.8 0-1.45-.35-1.85-.95"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'css':
    case 'scss':
    case 'less':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="M5.6 3.2c-1.1 0-1.55.55-1.55 1.55v1.7c0 .8-.45 1.35-1.25 1.55.8.2 1.25.75 1.25 1.55v1.7c0 1 .45 1.55 1.55 1.55m4.8-9.6c1.1 0 1.55.55 1.55 1.55v1.7c0 .8.45 1.35 1.25 1.55-.8.2-1.25.75-1.25 1.55v1.7c0 1-.45 1.55-1.55 1.55"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'json':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="M5.5 3c-1.1 0-1.6.55-1.6 1.6v1.8c0 .85-.45 1.35-1.2 1.6.75.25 1.2.75 1.2 1.6v1.8c0 1.05.5 1.6 1.6 1.6m5-10c1.1 0 1.6.55 1.6 1.6v1.8c0 .85.45 1.35 1.2 1.6-.75.25-1.2.75-1.2 1.6v1.8c0 1.05-.5 1.6-1.6 1.6"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="8" r="1.05" fill="currentColor" />
        </svg>
      )
    case 'html':
    case 'htm':
    case 'xml':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="M5.2 4.5 2 8l3.2 3.5m5.6-7L14 8l-3.2 3.5M9.1 3.5 6.9 12.5"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'vue':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="M2 3.25h2.7L8 9.1l3.3-5.85H14L8 13.5 2 3.25Z"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'sh':
    case 'zsh':
    case 'bash':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="m3.2 5 3.3 3-3.3 3m4.8 0h4.8"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'py':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-3.5">
          <path
            d="M8 2.2c-2.2 0-2.5.9-2.5 2v1.3h5v.8H4.2c-1.2 0-2 .8-2 2.4s.7 2.5 2 2.5h1.2V9.8c0-1.2.9-2 2.2-2h3.1c1 0 1.8-.7 1.8-1.8V4.2c0-1.1-.8-2-2.5-2H8Zm0 11.6c2.2 0 2.5-.9 2.5-2v-1.3h-5v-.8h6.3c1.2 0 2-.8 2-2.4s-.7-2.5-2-2.5h-1.2v1.4c0 1.2-.9 2-2.2 2H5.3c-1 0-1.8.7-1.8 1.8v1.8c0 1.1.8 2 2.5 2H8Z"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
        </svg>
      )
    default:
      return null
  }
}

export function antigravityToolCategoryColor(iconName: NativeChatToolIconName): string {
  switch (iconName) {
    case 'eye':
      return 'text-[var(--ag-accent)]'
    case 'search':
    case 'globe':
      return 'text-[var(--ag-search)]'
    case 'folder':
      return 'text-[var(--ag-folder)]'
    case 'square-terminal':
      return 'text-[var(--ag-terminal)]'
    case 'pencil':
      return 'text-[var(--ag-file-json)]'
    case 'plug':
    case 'bot':
    case 'brain':
      return 'text-[var(--ag-thought)]'
    case 'list-checks':
      return 'text-[var(--ag-accent)]'
    default:
      return 'text-chat-foreground-faint'
  }
}

/** Colored language/file-type icon for Antigravity tool rows, diff cards, and inline file pills. */
export function AntigravityFileIcon({
  filePath,
  className
}: {
  filePath: string | null | undefined
  className?: string
}): React.JSX.Element {
  const ext = extractExtension(filePath)
  const glyph = LanguageBrandGlyph({ ext })
  return (
    <span
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center',
        fileExtensionColorVar(ext),
        className
      )}
    >
      {glyph ?? <FileTypeIcon filePath={filePath} className="size-3.5" />}
    </span>
  )
}
