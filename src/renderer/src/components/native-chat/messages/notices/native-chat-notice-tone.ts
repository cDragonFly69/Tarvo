import type { NativeChatNoticeTone } from '../../../../../../shared/native-chat/transcript/notices/native-chat-notice'

export function noticeToneClass(tone: NativeChatNoticeTone): string {
  switch (tone) {
    case 'error':
      return 'text-destructive'
    case 'warning':
      return 'text-chat-warning'
    case 'notice':
      return 'text-chat-foreground-faint'
  }
}
