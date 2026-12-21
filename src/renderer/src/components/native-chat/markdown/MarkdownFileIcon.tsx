import { FileSpreadsheet, FileText, Hash, Image } from 'lucide-react'
import { FileLanguageIcon } from '@/components/icons/FileLanguageIcon'
import { LanguageBrandGlyph } from '../antigravity/AntigravityFileIcon'

export function MarkdownFileIcon({ filePath }: { filePath: string }): React.JSX.Element {
  const name = filePath.split(/[\\/]/).at(-1)?.toLowerCase()
  const ext = name?.split('.').at(-1)
  if (name === 'package.json') {
    return (
      <svg
        aria-hidden
        className="size-3.5 text-[var(--file-lang-ruby)]"
        viewBox="0 0 18 18"
        fill="currentColor"
      >
        <path
          fillRule="evenodd"
          d="M0 5h18v7H9v1H5v-1H0zM1 6v5h2V7h1v4h1V6zm5 0v6h2v-1h2V6zm2 1h1v3H8zm3-1v5h2V7h1v4h1V7h1v4h1V6z"
        />
      </svg>
    )
  }
  if (name === 'bun.lock' || name === 'bun.lockb' || ext === 'bun') {
    return (
      <svg aria-hidden className="size-3.5 text-foreground" viewBox="0 0 16 16" fill="currentColor">
        <path
          d="M8 1.5C7 4 1 3 1 9a7 5.5 0 0 0 14 0c0-4-4-5-7-7.5Z"
          stroke="currentColor"
          fill="var(--chat-canvas)"
        />
        <circle cx="5" cy="9" r="1" />
        <circle cx="11" cy="9" r="1" />
        <path d="M6.5 10h3q-1.5 4-3 0" fill="var(--file-lang-yaml)" />
      </svg>
    )
  }
  if (name && /\.(test|spec)\.ts$/.test(name)) {
    return (
      <FileLanguageIcon filePath={filePath} className="size-3.5 text-[var(--file-lang-yaml)]" />
    )
  }
  switch (ext) {
    case 'tsx':
    case 'jsx':
      return (
        <span
          aria-hidden
          data-file-language="react"
          className="size-3.5 text-[var(--file-lang-go)]"
        >
          <LanguageBrandGlyph ext={ext} />
        </span>
      )
    case 'html':
    case 'htm':
      return <Hash aria-hidden className="size-3.5 text-[var(--file-lang-html)]" />
    case 'xlsx':
    case 'csv':
      return <FileSpreadsheet aria-hidden className="size-3.5 text-[var(--file-lang-shell)]" />
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'svg':
      return <Image aria-hidden className="size-3.5 text-[var(--file-lang-kotlin)]" />
    case 'log':
    case 'txt':
      return <FileText aria-hidden className="size-3.5 text-muted-foreground" />
    default:
      return <FileLanguageIcon filePath={filePath} />
  }
}
