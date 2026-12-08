/** 设置 → 高级 里的环境检测入口（与 Muyu 设置页的入口等价）。 */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../settings/section-layout/SettingsGroup'
import { MuyuEnvironmentCheckPanel } from './MuyuEnvironmentCheckPanel'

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
      <div className="py-2 text-xs text-muted-foreground">
        {t(
          'muyu.environmentCheck.summary.warningBody',
          'Some checks did not pass. Use One-click fix or follow the guidance below.'
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('muyu.environmentCheck.title', 'Environment check')}</DialogTitle>
          </DialogHeader>
          <MuyuEnvironmentCheckPanel onClose={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </SettingsGroup>
  )
}
