import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import type { NativeChatToolIconName } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import type {
  NativeChatToolRunCategory,
  NativeChatToolRunCategoryCount
} from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'
import { NativeChatToolRunIcon } from '../lines/NativeChatToolIcon'
import { nativeChatToolRunCategoryColor } from '../lines/native-chat-tool-category-style'

const CATEGORY_ICON: Record<NativeChatToolRunCategory, NativeChatToolIconName> = {
  read: 'eye',
  edit: 'pencil',
  command: 'square-terminal',
  search: 'search',
  other: 'wrench'
}

function categoryLabel(category: NativeChatToolRunCategory, t: Translate = translate): string {
  switch (category) {
    case 'read':
      return t('components.native-chat.tool.categoryRead', 'Read files')
    case 'edit':
      return t('components.native-chat.tool.categoryEdit', 'Edited files')
    case 'command':
      return t('components.native-chat.tool.categoryCommand', 'Ran commands')
    case 'search':
      return t('components.native-chat.tool.categorySearch', 'Searched and listed')
    case 'other':
      return t('components.native-chat.tool.categoryOther', 'Other tools')
  }
}

/** Compact borderless category counts for the tool-run summary line. */
export function NativeChatToolRunCategoryChips({
  categories
}: {
  categories: readonly NativeChatToolRunCategoryCount[]
}): React.JSX.Element | null {
  const t = useTranslate()
  if (categories.length === 0) {
    return null
  }
  return (
    <span
      className="inline-flex min-w-0 flex-wrap items-center gap-1"
      data-native-chat-tool-run-chips=""
    >
      {categories.map(({ category, count }) => {
        const label = categoryLabel(category, t)
        return (
          <span
            key={category}
            role="img"
            data-native-chat-tool-run-chip={category}
            aria-label={`${label}: ${count}`}
            title={label}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-chat-code-surface px-1.5 py-0.5 text-xs font-medium tabular-nums text-chat-foreground-faint transition-colors group-hover/tool-run:text-chat-foreground"
          >
            <NativeChatToolRunIcon
              iconName={CATEGORY_ICON[category]}
              className={cn('size-3', nativeChatToolRunCategoryColor(category))}
              glyphClassName="size-2.5"
            />
            <span aria-hidden>{count}</span>
          </span>
        )
      })}
    </span>
  )
}
