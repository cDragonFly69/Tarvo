/** 设置 → 高级 里的环境检测入口（与 Muyu 设置页的入口等价）。 */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../settings/section-layout/SettingsGroup'
import { EnvironmentCheckDialog } from './MuyuEnvironmentCheckPanel'

export function MuyuEnvironmentCheckSettingsSection(): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  return (
    <SettingsGroup
      id="advanced-environment-check"
      title={t('muyu.environmentCheck.title', 'Environment check')}
      description={t(
        'muyu.environmentCheck.description',
        "Checks the proxy IP location, this computer's location services, time zone, region, system language and anonymous AI endpoint connectivity."
      )}
      action={
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t('muyu.environmentCheck.recheck', 'Check again')}
        </Button>
      }
    >
      {open ? <EnvironmentCheckDialog onClose={() => setOpen(false)} /> : null}
    </SettingsGroup>
  )
}
