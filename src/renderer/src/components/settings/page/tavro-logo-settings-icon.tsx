import { createElement } from 'react'
import type { SettingsNavIconProps } from '@/components/settings/navigation/settings-navigation-types'
import tavroBrandIcon from '@/assets/tavro-brand-icon.png'
import { cn } from '@/lib/class-names'

export function TavroLogoSettingsIcon({ className }: SettingsNavIconProps): React.JSX.Element {
  return createElement('img', {
    src: tavroBrandIcon,
    alt: '',
    'aria-hidden': true,
    className: cn('rounded-[4px] object-contain', className)
  })
}
