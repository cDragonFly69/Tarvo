import { ShieldCheck } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'
import { AgentEnvironmentPanel, type AgentEnvironmentPanelProps } from './AgentEnvironmentPanel'

export function AgentEnvironmentDialog({
  onClose,
  startupDisabled,
  onStartupDisabledChange,
  agentSelector,
  ...panel
}: AgentEnvironmentPanelProps & {
  onClose: () => void
  startupDisabled?: boolean
  onStartupDisabledChange?: (disabled: boolean) => void
  agentSelector?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent
        surface="security"
        className="flex max-h-[min(680px,calc(100dvh-3rem))] flex-col overflow-hidden sm:max-w-xl"
      >
        <DialogHeader className="shrink-0 mr-5 mb-4">
          <DialogTitle className="flex items-center">
            <ShieldCheck className="mr-2 size-4" />
            {t('agentEnvironment.open', 'Environment check')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'agentEnvironment.description',
              'Check the proxy IP location, location services, time zone, region, system language, and anonymous AI API connectivity.'
            )}
          </DialogDescription>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t('agentEnvironment.host', 'Host: {{host}}', { host: panel.hostName })}</span>
            {agentSelector}
          </div>
        </DialogHeader>
        <div className="scrollbar-sleek min-h-0 overflow-y-auto pr-3">
          <AgentEnvironmentPanel {...panel} />
        </div>
        <div className="flex shrink-0 items-center justify-end gap-3 pt-4">
          {onStartupDisabledChange ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={startupDisabled}
                onCheckedChange={(checked) => onStartupDisabledChange(checked === true)}
              />
              {t('agentEnvironment.skipStartup', 'Do not check on next startup')}
            </label>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('agentEnvironment.close', 'Close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
