import {
  BookOpen,
  Bot,
  Settings2,
  Image,
  LockKeyhole,
  PenTool,
  Sparkle,
  type LucideIcon
} from 'lucide-react'
import { FileLanguageIcon } from '@/components/icons/FileLanguageIcon'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { basename } from '@/lib/path'
import { fileExtension } from '@/lib/file-icons/file-language'
import { useActivePluginIconTheme } from '@/store/plugins/appearance/plugin-icon-themes'

const namedIcons = new Map<string, [LucideIcon, string]>([
  ['readme.md', [BookOpen, 'text-[var(--file-lang-markdown)]']],
  ['agents.md', [Bot, 'text-[var(--file-lang-kotlin)]']],
  ['claude.md', [Sparkle, 'text-[var(--file-lang-html)]']],
  ['.nvmrc', [Settings2, 'text-[var(--file-lang-shell)]']],
  ['.oxlintrc', [Settings2, 'text-[var(--file-lang-typescript)]']],
  ['.oxlintrc.json', [Settings2, 'text-[var(--file-lang-typescript)]']],
  ['.oxfmtrc.json', [Settings2, 'text-[var(--file-lang-css)]']]
])
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif'])
const lockNames = new Set(['package-lock.json', 'pnpm-lock.yaml', 'bun.lockb'])

export function ExplorerFileIcon({ filePath }: { filePath: string }): React.JSX.Element {
  const theme = useActivePluginIconTheme((state) => state.theme)
  const size = 'size-4 shrink-0'
  if (theme) {
    return <FileTypeIcon filePath={filePath} className={size} />
  }

  const name = basename(filePath).toLowerCase()
  const named = namedIcons.get(name)
  if (named) {
    const [Icon, color] = named
    return <Icon aria-hidden className={`${size} ${color}`} />
  }
  const extension = fileExtension(name)
  if (extension === 'lock' || lockNames.has(name)) {
    return <LockKeyhole aria-hidden className={`${size} text-[var(--file-lang-json)]`} />
  }
  if (extension === 'svg') {
    return <PenTool aria-hidden className={`${size} text-[var(--file-lang-html)]`} />
  }
  if (imageExtensions.has(extension)) {
    return <Image aria-hidden className={`${size} text-[var(--file-lang-css)]`} />
  }
  return <FileLanguageIcon filePath={filePath} className={size} />
}
