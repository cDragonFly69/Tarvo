import { useId, type SVGProps } from 'react'
import { cn } from '@/lib/class-names'

export type TbotsIconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & {
  size?: number | string
  strokeWidth?: number | string
}

/** Obsidian squircle sub-brand badge for Tbots, matching Tavro's slanted-T and orange cut language. */
export function TbotsIcon({
  className,
  size,
  strokeWidth: _strokeWidth,
  ...props
}: TbotsIconProps): React.JSX.Element {
  const rawId = useId()
  const gradId = `tbots-obsidian-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size ?? '1em'}
      height={size ?? '1em'}
      fill="none"
      aria-hidden="true"
      data-tbots-icon=""
      className={cn('shrink-0', className)}
      {...props}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="24%" y2="100%">
          <stop stopColor="#202028" />
          <stop offset="0.6" stopColor="#0f0f15" />
          <stop offset="1" stopColor="#08080e" />
        </linearGradient>
      </defs>
      <rect
        x="1"
        y="1"
        width="22"
        height="22"
        rx="6"
        fill={`url(#${gradId})`}
        stroke="#47474e"
        strokeWidth="0.9"
      />
      <path d="M4.55 8.4 C4.92 6.85 6.08 5.95 7.6 5.95 H14.25 L13.15 8.55 H4.55 Z" fill="#f8f6f3" />
      <path d="M15.7 5.95 H19.5 L18.4 8.55 H14.6 Z" fill="#ff551e" />
      <rect x="5.1" y="10.1" width="13.8" height="8.2" rx="3.2" fill="#f8f6f3" />
      <rect x="8.35" y="12.35" width="2.1" height="3.7" rx="1.05" fill="#0c0c12" />
      <rect x="13.55" y="12.35" width="2.1" height="3.7" rx="1.05" fill="#0c0c12" />
    </svg>
  )
}
