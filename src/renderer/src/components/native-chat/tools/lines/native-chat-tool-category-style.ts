import {
  nativeChatToolCategoryBucket,
  type NativeChatToolRunCategory
} from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'
import type { NativeChatToolCategory } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'

export const NATIVE_CHAT_TOOL_RUN_CATEGORY_COLOR: Record<NativeChatToolRunCategory, string> = {
  read: 'text-[var(--chat-tool-read)]',
  edit: 'text-[var(--chat-tool-edit)]',
  command: 'text-[var(--chat-tool-command)]',
  search: 'text-[var(--chat-tool-search)]',
  other: 'text-chat-foreground-faint'
}

export function nativeChatToolRunCategoryColor(category: NativeChatToolRunCategory): string {
  return NATIVE_CHAT_TOOL_RUN_CATEGORY_COLOR[category]
}

export function nativeChatToolCategoryColor(category: NativeChatToolCategory | null): string {
  return NATIVE_CHAT_TOOL_RUN_CATEGORY_COLOR[nativeChatToolCategoryBucket(category)]
}
