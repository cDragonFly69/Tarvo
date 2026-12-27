import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { isMacUserAgent } from '@/app-shell/platform/user-agent-platform'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import { SettingsGroup } from '../section-layout/SettingsGroup'

const CUA_DRIVER_COMMAND_DETAIL_PATTERN = /(?:^|[/\\])cua-driver(?:["']?(?:\s|$))/i

export function isMacCuaDriver(server: McpServerView, platform: NodeJS.Platform): boolean {
  if (platform !== 'darwin' || server.transport !== 'command') {
    return false
  }
  const normalizedName = server.name.trim().toLowerCase()
  return (
    normalizedName === 'cua-driver' ||
    normalizedName.startsWith('cua-driver-') ||
    CUA_DRIVER_COMMAND_DETAIL_PATTERN.test(server.detail)
  )
}

export function CuaDriverPermissionGuide({
  target,
  onClose
}: {
  target: RuntimeClientTarget
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const local = target.kind === 'local' && isMacUserAgent() && !isWebClientLocation()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const openSettings = (id: 'accessibility' | 'screen'): void => {
    if (!local || pending) {
      return
    }
    setPending(true)
    setFailed(false)
    void window.api.developerPermissions.openSettings({ id }).then(
      () => setPending(false),
      () => {
        setPending(false)
        setFailed(true)
      }
    )
  }
  return (
    <div className="space-y-4 p-6">
      <DialogTitle>
        {t('settings.mcpServers.cuaPermissions.title', 'Cua Driver system permissions')}
      </DialogTitle>
      <DialogDescription>
        {t(
          'settings.mcpServers.cuaPermissions.description',
          'In Privacy & Security on the Mac running Cua Driver, enable CuaDriver under Accessibility and Screen Recording. macOS requires you to confirm each switch.'
        )}
      </DialogDescription>
      <p className="text-sm text-muted-foreground">
        {t(
          'settings.mcpServers.cuaPermissions.identity',
          'Permissions granted to Tavro do not confirm access for the separately installed CuaDriver app. If CuaDriver is missing from a list, add the installed app with the + button.'
        )}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(
          'settings.mcpServers.cuaPermissions.autoDetectHint',
          'When CuaDriver.app is installed in Applications, Tavro finds it automatically without PATH setup. If clicks or screenshots fail, use the buttons below to grant macOS access.'
        )}
      </p>
      {local ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => void openSettings('accessibility')}>
            <ExternalLink />
            {t('settings.mcpServers.cuaPermissions.accessibility', 'Open Accessibility')}
          </Button>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => void openSettings('screen')}
          >
            <ExternalLink />
            {t('settings.mcpServers.cuaPermissions.screen', 'Open Screen Recording')}
          </Button>
        </div>
      ) : (
        <p className="text-sm">
          {t(
            'settings.mcpServers.cuaPermissions.remote',
            'Complete these steps on the Mac running this server. System Settings cannot be opened from this client.'
          )}
        </p>
      )}
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t(
            'auto.components.settings.DeveloperPermissionsPane.openSettingsFailed',
            'Could not open System Settings'
          )}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          {t('bots.apps.close', 'Close')}
        </Button>
      </div>
    </div>
  )
}

export function CuaDriverPermissionSetup({ target }: { target: RuntimeClientTarget }) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  return (
    <>
      <SettingsGroup>
        <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-sm">
              {t('settings.mcpServers.cuaPermissions.title', 'Cua Driver system permissions')}
            </div>
            <p className="text-xs text-muted-foreground">
              {t(
                'settings.mcpServers.cuaPermissions.rowHint',
                'Desktop clicks and screenshots require macOS Accessibility and Screen Recording permissions.'
              )}
            </p>
          </div>
          <Button variant="secondary" size="pill" onClick={() => setOpen(true)}>
            {t('settings.mcpServers.cuaPermissions.setup', 'Set up permissions')}
          </Button>
        </div>
      </SettingsGroup>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent surface="security" size="flush" scrollable showCloseButton={false}>
          <CuaDriverPermissionGuide target={target} onClose={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}
