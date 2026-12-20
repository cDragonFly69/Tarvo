import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { cn } from '@/lib/class-names'
import { resolveFileLanguage, type FileLanguageId } from '@/lib/file-icons/file-language'

type KnownFileLanguage = Exclude<FileLanguageId, 'unknown'>

const LANGUAGE_COLOR_CLASS: Record<KnownFileLanguage, string> = {
  typescript: 'text-[var(--file-lang-typescript)]',
  javascript: 'text-[var(--file-lang-javascript)]',
  python: 'text-[var(--file-lang-python)]',
  go: 'text-[var(--file-lang-go)]',
  rust: 'text-[var(--file-lang-rust)]',
  java: 'text-[var(--file-lang-java)]',
  kotlin: 'text-[var(--file-lang-kotlin)]',
  swift: 'text-[var(--file-lang-swift)]',
  ruby: 'text-[var(--file-lang-ruby)]',
  php: 'text-[var(--file-lang-php)]',
  csharp: 'text-[var(--file-lang-csharp)]',
  c: 'text-[var(--file-lang-c)]',
  cpp: 'text-[var(--file-lang-cpp)]',
  sql: 'text-[var(--file-lang-sql)]',
  shell: 'text-[var(--file-lang-shell)]',
  json: 'text-[var(--file-lang-json)]',
  yaml: 'text-[var(--file-lang-yaml)]',
  toml: 'text-[var(--file-lang-toml)]',
  markdown: 'text-[var(--file-lang-markdown)]',
  css: 'text-[var(--file-lang-css)]',
  html: 'text-[var(--file-lang-html)]',
  vue: 'text-[var(--file-lang-vue)]'
}

function MonoGlyph({
  symbol,
  compact = false
}: {
  symbol: string
  compact?: boolean
}): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
      <text
        x="8"
        y={compact ? 11.2 : 11.7}
        textAnchor="middle"
        fill="currentColor"
        fontSize={compact ? 6.6 : 9.2}
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        letterSpacing="-0.3"
      >
        {symbol}
      </text>
    </svg>
  )
}

function BrandGlyph({ language }: { language: KnownFileLanguage }): React.JSX.Element {
  switch (language) {
    case 'typescript':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
          <path
            d="M1.2 3.6h6.6v1.65H5.35v7.15H3.65V5.25H1.2V3.6Zm10.45-.15c1.38 0 2.42.55 2.95 1.5l-1.35.85c-.34-.54-.88-.82-1.6-.82-.82 0-1.34.36-1.34.94 0 .56.44.84 1.52 1.12 1.65.42 2.87 1.02 2.87 2.66 0 1.72-1.34 2.85-3.22 2.85-1.56 0-2.78-.68-3.33-1.8l1.38-.82c.4.72 1.06 1.1 1.97 1.1.92 0 1.52-.42 1.52-1.08 0-.62-.46-.94-1.64-1.24-1.56-.4-2.73-1.02-2.73-2.58 0-1.62 1.24-2.68 3-2.68Z"
            fill="currentColor"
          />
        </svg>
      )
    case 'javascript':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
          <path
            d="M5 3.6h1.7v5.85c0 1.98-1.1 3.1-2.88 3.1-1.25 0-2.2-.5-2.72-1.38l1.34-.85c.3.48.74.74 1.32.74.78 0 1.24-.48 1.24-1.56V3.6Zm6.65-.15c1.38 0 2.42.55 2.95 1.5l-1.35.85c-.34-.54-.88-.82-1.6-.82-.82 0-1.34.36-1.34.94 0 .56.44.84 1.52 1.12 1.65.42 2.87 1.02 2.87 2.66 0 1.72-1.34 2.85-3.22 2.85-1.56 0-2.78-.68-3.33-1.8l1.38-.82c.4.72 1.06 1.1 1.97 1.1.92 0 1.52-.42 1.52-1.08 0-.62-.46-.94-1.64-1.24-1.56-.4-2.73-1.02-2.73-2.58 0-1.62 1.24-2.68 3-2.68Z"
            fill="currentColor"
          />
        </svg>
      )
    case 'python':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
          <path
            d="M8 2.2c-2.2 0-2.5.9-2.5 2v1.3h5v.8H4.2c-1.2 0-2 .8-2 2.4s.7 2.5 2 2.5h1.2V9.8c0-1.2.9-2 2.2-2h3.1c1 0 1.8-.7 1.8-1.8V4.2c0-1.1-.8-2-2.5-2H8Zm0 11.6c2.2 0 2.5-.9 2.5-2v-1.3h-5v-.8h6.3c1.2 0 2-.8 2-2.4s-.7-2.5-2-2.5h-1.2v1.4c0 1.2-.9 2-2.2 2H5.3c-1 0-1.8.7-1.8 1.8v1.8c0 1.1.8 2 2.5 2H8Z"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'css':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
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
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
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
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
          <path
            d="M5.2 4.5 2 8l3.2 3.5m5.6-7L14 8l-3.2 3.5M9.1 3.5 6.9 12.5"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'shell':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
          <path
            d="m3.2 5 3.3 3-3.3 3m4.8 0h4.8"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'markdown':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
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
    case 'vue':
      return (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden className="size-full">
          <path
            d="M2 3.25h2.7L8 9.1l3.3-5.85H14L8 13.5 2 3.25Z"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'go':
      return <MonoGlyph symbol="GO" compact />
    case 'rust':
      return <MonoGlyph symbol="RS" compact />
    case 'java':
      return <MonoGlyph symbol="J" />
    case 'kotlin':
      return <MonoGlyph symbol="K" />
    case 'swift':
      return <MonoGlyph symbol="SW" compact />
    case 'ruby':
      return <MonoGlyph symbol="RB" compact />
    case 'php':
      return <MonoGlyph symbol="PHP" compact />
    case 'csharp':
      return <MonoGlyph symbol="C#" compact />
    case 'c':
      return <MonoGlyph symbol="C" />
    case 'cpp':
      return <MonoGlyph symbol="C++" compact />
    case 'sql':
      return <MonoGlyph symbol="SQL" compact />
    case 'yaml':
      return <MonoGlyph symbol="YML" compact />
    case 'toml':
      return <MonoGlyph symbol="T" />
  }
}

/** Shared coloured language/file-type icon for tool rows, diff cards, and inline file pills. */
export function FileLanguageIcon({
  filePath,
  className
}: {
  filePath: string | null | undefined
  className?: string
}): React.JSX.Element {
  const language = resolveFileLanguage(filePath)
  if (language === 'unknown') {
    return <FileTypeIcon filePath={filePath} className={className ?? 'size-3.5'} />
  }
  return (
    <span
      aria-hidden
      data-file-language={language}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        LANGUAGE_COLOR_CLASS[language],
        className ?? 'size-3.5'
      )}
    >
      <BrandGlyph language={language} />
    </span>
  )
}
