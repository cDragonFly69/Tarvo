import { createElement } from 'react'
import type { SettingsNavIconProps } from '@/components/settings/navigation/settings-navigation-types'
import logo from '../../../../../../resources/logo.svg'
import { cn } from '@/lib/class-names'

export function TavroLogoSettingsIcon({ className }: SettingsNavIconProps): React.JSX.Element {
  return createElement('img', {
    src: logo,
    alt: '',
    'aria-hidden': true,
    className: cn('object-contain invert dark:invert-0', className)
  })
}
