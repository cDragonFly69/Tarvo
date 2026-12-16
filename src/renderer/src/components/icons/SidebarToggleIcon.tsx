import type React from 'react'

export function SidebarToggleIcon({
  side,
  size = 16,
  className
}: {
  side: 'left' | 'right'
  size?: number
  className?: string
}): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className={className}
    >
      <rect
        x="1.5"
        y="3.5"
        width="13"
        height="9"
        rx="2.2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d={side === 'left' ? 'M6 3.5v9' : 'M10 3.5v9'}
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  )
}
