// Provider marks from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT).
import type { FC, SVGProps } from 'react'
import { cn } from '@/lib/class-names'
import { OpenAI, ClaudeAI, AntigravityIcon } from './usage-provider-brand-icons'
import { grokIcon, cursorIcon, opencodeIcon, piIcon, museIcon } from './usage-provider-icon-data'
import { ProviderPackageIcon } from './ProviderPackageIcon'
import type { UsageProviderKind } from './usage-view-types'

const PROVIDER_ICONS: Record<UsageProviderKind, FC<SVGProps<SVGSVGElement>>> = {
  codex: OpenAI,
  claude: ClaudeAI,
  grok: (props) => <ProviderPackageIcon icon={grokIcon} {...props} />,
  cursor: (props) => <ProviderPackageIcon icon={cursorIcon} {...props} />,
  opencode: (props) => <ProviderPackageIcon icon={opencodeIcon} {...props} />,
  antigravity: AntigravityIcon,
  pi: (props) => <ProviderPackageIcon icon={piIcon} {...props} />,
  muse: (props) => <ProviderPackageIcon icon={museIcon} {...props} />
}

export function ProviderInstanceIcon({
  driverKind,
  iconClassName
}: {
  driverKind: UsageProviderKind
  displayName?: string
  iconClassName: string
}) {
  const Icon = PROVIDER_ICONS[driverKind]
  return (
    <span className="relative isolate z-30 inline-flex shrink-0 items-center justify-center overflow-visible">
      <Icon className={cn('size-5 shrink-0', iconClassName)} aria-hidden />
    </span>
  )
}

import { PROVIDER_PRESENTATION } from './usage-providers'

export function UsageProviderMark({
  provider,
  className
}: {
  readonly provider: UsageProviderKind
  readonly className: string
}) {
  const presentation = PROVIDER_PRESENTATION[provider]
  return (
    <ProviderInstanceIcon
      driverKind={presentation.driverKind}
      displayName={presentation.label}
      iconClassName={className}
    />
  )
}
