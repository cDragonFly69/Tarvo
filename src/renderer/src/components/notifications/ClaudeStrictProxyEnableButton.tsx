import { useState } from 'react'
import { Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import {
  readManagedNetworkBridge,
  writeStrictProxyEnabled
} from '../right-sidebar/network/monitor/NetworkStrictProxyBridge'

/** Turns strict proxy back on from a paused-Claude notice; the guard then resumes Claude itself. */
export function ClaudeStrictProxyEnableButton(): React.JSX.Element | null {
  const t = useTranslate()
  const [saving, setSaving] = useState(false)
  const bridge = readManagedNetworkBridge()
  if (!bridge) {
    return null
  }
  const enable = async (): Promise<void> => {
    setSaving(true)
    const result = await writeStrictProxyEnabled(bridge, true)
    setSaving(false)
    if (!result.ok) {
      toast.error(
        result.reason === 'no-proxy'
          ? t(
              'components.rightSidebar.network.strictProxyNoProxyError',
              'No running proxy was found. Open your proxy app or enter a fixed proxy address below.'
            )
          : t(
              'components.rightSidebar.network.strictProxySaveError',
              'Could not save proxy lock setting. Please try again.'
            )
      )
    }
  }
  return (
    <Button
      type="button"
      size="xs"
      disabled={saving}
      onClick={() => void enable()}
      data-claude-enable-strict-proxy=""
    >
      {saving ? (
        <Loader2 className="size-3 animate-spin" aria-hidden />
      ) : (
        <ShieldCheck className="size-3" aria-hidden />
      )}
      {t('components.rightSidebar.network.claudeEnableStrictProxy', 'Turn on strict proxy')}
    </Button>
  )
}
