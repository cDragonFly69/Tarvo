import { useCallback, type RefObject } from 'react'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import type { LinkActionRequest } from '@/components/link-actions/link-action-request'
import { openDetectedFilePath } from '@/components/terminal-pane/links/files/terminal-file-open-routing'
import { routeNativeChatHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { resolveNativeChatFileLink } from './native-chat-file-link'
import type { NativeChatFileLinkContext } from './native-chat-file-link-context'
import { showFileLinkUnresolvedToast } from './native-chat-file-link-toasts'
import { nativeChatFileOpenDeps } from './native-chat-link-target-actions'

/** Left-clicking a chat file link opens directly in the side preview/editor; alternate actions live in the context menu. */
export function useNativeChatFileLinkClick(
  context: NativeChatFileLinkContext | null,
  _request?: (request: LinkActionRequest) => void,
  _rootRef?: RefObject<HTMLElement | null>
): CommentMarkdownLinkClickHandler | undefined {
  const openFileLink = useCallback<CommentMarkdownLinkClickHandler>(
    (event, href) => {
      if (!context) {
        return
      }
      const route = routeNativeChatHref(href)
      if (route.kind !== 'file') {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const target = resolveNativeChatFileLink(href, context)
      if (!target) {
        showFileLinkUnresolvedToast(route.pathText)
        return
      }
      openDetectedFilePath(target.absolutePath, target.line, target.column, {
        ...nativeChatFileOpenDeps(target, context),
        openWithSystemDefault: event.shiftKey
      })
    },
    [context]
  )
  return context ? openFileLink : undefined
}
