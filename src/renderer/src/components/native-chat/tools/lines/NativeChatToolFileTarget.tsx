import { FileText } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { createNativeChatFileHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { useNativeChatLinkClick } from '../../links/actions/native-chat-link-click-context'

/** Expose the full path accessibly; a link handler opens the file without toggling its row. */
export function NativeChatToolFileTarget({
  path,
  label,
  className,
  openable = true,
  tone = 'muted'
}: {
  path: string
  label: string
  className: string
  /** False when there is nothing left to open, such as a deleted file. */
  openable?: boolean
  /** Antigravity file pills color the label through the surrounding pill tokens. */
  tone?: 'muted' | 'inherit'
}): React.JSX.Element {
  const chatLinkClick = useNativeChatLinkClick()
  const onLinkClick = openable ? chatLinkClick : undefined
  const toneClass =
    tone === 'inherit'
      ? 'bg-transparent text-inherit'
      : 'bg-transparent text-muted-foreground transition-colors hover:text-foreground group-hover/tool-target:text-foreground'
  if (!onLinkClick) {
    return (
      <>
        <span className={cn(className, toneClass)} title={path} aria-hidden="true">
          {label}
        </span>
        <span className="sr-only">{path}</span>
      </>
    )
  }
  const href = createNativeChatFileHref(path, 'literal')
  return (
    <span
      role="link"
      tabIndex={0}
      data-native-chat-link-href={href}
      data-native-chat-file-link
      className={cn(
        className,
        toneClass,
        'cursor-pointer rounded-sm border-0 no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      )}
      title={path}
      aria-label={path}
      onClick={(event) => {
        // The row around this is its expand button; opening the file must not also toggle it.
        event.stopPropagation()
        onLinkClick(event, href)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              cancelable: true,
              detail: 0,
              altKey: event.altKey,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              shiftKey: event.shiftKey
            })
          )
        }
      }}
    >
      {label}
    </span>
  )
}

export function NativeChatToolFilePill({
  path,
  label,
  icon,
  openable
}: {
  path: string
  label: string
  icon?: React.ReactNode
  openable?: boolean
}): React.JSX.Element {
  return (
    <span className="group/tool-target inline-flex min-w-0 max-w-full items-center gap-1.5 bg-transparent text-muted-foreground transition-colors hover:text-foreground">
      {icon ?? (
        <FileText aria-hidden="true" className="size-3 shrink-0 opacity-70" strokeWidth={1.5} />
      )}
      <NativeChatToolFileTarget
        path={path}
        label={label}
        className="min-w-0 truncate"
        openable={openable}
      />
    </span>
  )
}
