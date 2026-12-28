import { useEffect, useState } from 'react'
import tavroBrandIcon from '@/assets/tavro-brand-icon.png'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'

export function AboutTavroDialog({
  open,
  onOpenChange,
  appVersion
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  appVersion?: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const [fetchedVersion, setFetchedVersion] = useState<string | null>(null)
  useEffect(() => {
    if (!open || appVersion) {
      return
    }
    let active = true
    void window.api?.updater
      ?.getVersion?.()
      .then((version) => {
        if (active && typeof version === 'string' && version.trim()) {
          setFetchedVersion(version.trim())
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [open, appVersion])
  const version = appVersion ?? fetchedVersion
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader>
          <div className="flex items-start gap-3.5">
            <img
              src={tavroBrandIcon}
              alt=""
              aria-hidden="true"
              data-about-tavro-logo=""
              className="size-12 shrink-0 rounded-xl object-contain shadow-xs"
            />
            <div className="min-w-0 space-y-1 text-left">
              <DialogTitle>{t('sidebar.accountMenu.aboutTitle', 'About Tavro')}</DialogTitle>
              <DialogDescription>
                {t(
                  'sidebar.accountMenu.aboutDescription',
                  'Multi-agent workbench: local and remote workspaces, agent sessions, and account quotas.'
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div
          data-about-tavro-version=""
          className="rounded-lg border border-border/70 bg-muted/35 px-3 py-2 text-xs text-muted-foreground"
        >
          {t('dravion.product.version', 'Tavro {{version}}', { version: version ?? '…' })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
