import { FileLanguageIcon } from '@/components/icons/FileLanguageIcon'
import { cn } from '@/lib/class-names'
import type { NativeChatToolIconName } from '../../../../../shared/native-chat/tools/native-chat-tool-icon'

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

/** Coloured language/file-type icon shared with the rest of native chat. */
export function AntigravityFileIcon({
  filePath,
  className
}: {
  filePath: string | null | undefined
  className?: string
}): React.JSX.Element {
  return (
    <span className={cn('inline-flex size-4 shrink-0 items-center justify-center', className)}>
      <FileLanguageIcon filePath={filePath} className="size-3.5" />
    </span>
  )
}
