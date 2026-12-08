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
      title={t('muyu.environmentCheck.title', '环境检测')}
      description={t(
        'muyu.environmentCheck.description',
        '检测代理 IP 所在地、电脑定位服务、时区、电脑位置信息、系统语言与匿名 AI 接口连通性。'
      )}
      action={
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t('muyu.environmentCheck.recheck', '重新检测')}
        </Button>
      }
    >
      <div className="py-2 text-xs text-muted-foreground">
        {t(
          'muyu.environmentCheck.summary.warningBody',
          '部分检测项未通过，请点击“一键修复”或按下方指引调整。'
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('muyu.environmentCheck.title', '环境检测')}</DialogTitle>
          </DialogHeader>
          <MuyuEnvironmentCheckPanel onClose={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </SettingsGroup>
  )
}
