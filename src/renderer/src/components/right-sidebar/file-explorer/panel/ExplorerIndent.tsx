const INDENT = 14

/** The first guide sits under the parent chevron, including when the display root is scoped. */
export function ExplorerIndent({ depth }: { depth: number }): React.JSX.Element | null {
  if (depth <= 0) {
    return null
  }
  return (
    <span
      aria-hidden
      className="pointer-events-none -mr-1.5 shrink-0 self-stretch opacity-70"
      style={{
        width: depth * INDENT,
        backgroundImage: 'linear-gradient(to right, var(--border) 1px, transparent 1px)',
        backgroundSize: `${INDENT}px 100%`,
        backgroundPosition: '6px 0'
      }}
    />
  )
}
