import { createElement } from 'react'
import type { SettingsNavIconProps } from '@/components/settings/navigation/settings-navigation-types'
import tavroNavIcon from '@/assets/tavro-nav.svg'
import { cn } from '@/lib/class-names'

export function TavroLogoSettingsIcon({ className }: SettingsNavIconProps): React.JSX.Element {
  return createElement('img', {
    src: tavroNavIcon,
    alt: '',
    'aria-hidden': true,
    className: cn('object-contain', className)
  })
}
