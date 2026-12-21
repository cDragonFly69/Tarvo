import { AntigravityFileIcon } from './AntigravityFileIcon'
import { NativeChatToolFileTarget } from '../tools/lines/NativeChatToolFileTarget'

/** Plan A: borderless and transparent until hover; shared by Antigravity tool rows and diff cards. */
export const ANTIGRAVITY_FILE_PILL_CLASS =
  'inline-flex min-w-0 max-w-full items-center gap-1 rounded border-0 bg-transparent px-1 py-0.5 font-mono text-chat-code text-[var(--ag-pill-foreground)] transition-colors duration-150 hover:bg-[var(--ag-pill-hover-surface)] hover:text-[var(--ag-pill-hover-foreground)]'

export function AntigravityFilePill({
  filePath,
  path,
  label,
  openable = true
}: {
  filePath: string
  path: string
  label: string
  openable?: boolean
}): React.JSX.Element {
  return (
    <span data-antigravity-file-pill="true" className={ANTIGRAVITY_FILE_PILL_CLASS}>
      <AntigravityFileIcon filePath={filePath} className="size-3.5" />
      <NativeChatToolFileTarget
        path={path}
        label={label}
        className="min-w-0 truncate text-inherit"
        tone="inherit"
        openable={openable}
      />
    </span>
  )
}
