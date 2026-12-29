import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { TavroShieldBlockedCard } from './TavroShieldBlockedCard'
import { TavroShieldToggleGroup } from './TavroShieldToggleGroup'
import { TavroShieldHealthCard } from './TavroShieldHealthCard'
import { TavroShieldNodeManager } from './TavroShieldNodeManager'
import { TavroShieldPopoverHeader } from './TavroShieldPopoverHeader'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

type TavroShieldPopoverProps = {
  panel: UseTavroShieldPanelResult
  /** When set, the header shows an explicit close (×) button. */
  onClose?: () => void
}

export function TavroShieldPopover({ panel, onClose }: TavroShieldPopoverProps): React.JSX.Element {
  const t = useTranslate()
  const {
    snapshot,
    isStale,
    probing,
    saving,
    autoConfiguring,
    testingNodeId,
    error,
    actionNotice
  } = panel
  const [copied, setCopied] = useState(false)
  const [nodesExpanded, setNodesExpanded] = useState(false)
  const isProtected = snapshot.settings.tier !== 'off'

  const handleCopyReport = async (): Promise<void> => {
    const report = await panel.exportReport()
    try {
      await navigator.clipboard?.writeText(report)
    } catch {
      // Clipboard may be unavailable in headless tests; still mark feedback
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1_500)
  }

  return (
    <div
      data-testid="tavro-shield-popover"
      className="w-[348px] max-w-[calc(100vw-2rem)] space-y-3 text-xs text-foreground"
    >
      <TavroShieldPopoverHeader
        panel={panel}
        copied={copied}
        onCopyReport={() => void handleCopyReport()}
        onClose={onClose}
      />

      {error && (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-2xs text-destructive"
        >
          {error}
        </p>
      )}

      <TavroShieldHealthCard
        snapshot={snapshot}
        isStale={isStale}
        probing={probing}
        saving={saving}
        onProbeHealth={panel.probeHealth}
        onTrustNewExit={panel.trustNewExit}
      />

      <TavroShieldBlockedCard
        snapshot={snapshot}
        probing={probing}
        saving={saving}
        actionNotice={actionNotice}
        onProbeHealth={panel.probeHealth}
        onTrustNewExit={panel.trustNewExit}
      />

      <section className="space-y-2.5">
        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-2">
          <span className="text-2xs font-medium text-foreground">
            {t(
              'components.native-chat.composer.shield.masterToggleLabel',
              'Privacy & network protection'
            )}
            <span
              className="block font-normal text-muted-foreground"
              data-testid="shield-mode-description"
            >
              {isProtected
                ? t(
                    'components.native-chat.composer.shield.standardHint',
                    'Hide personal files and private keys, and guard exit stability once a proxy is configured.'
                  )
                : t(
                    'components.native-chat.composer.shield.offHint',
                    'Use your usual network and file permissions.'
                  )}
            </span>
          </span>
          <Switch
            size="compact"
            checked={isProtected}
            disabled={saving}
            data-testid="shield-master-toggle"
            aria-label={t(
              'components.native-chat.composer.shield.masterToggleLabel',
              'Privacy & network protection'
            )}
            onCheckedChange={(checked) =>
              void panel.updateSettings({ tier: checked ? 'standard' : 'off' })
            }
          />
        </label>

        <TavroShieldToggleGroup panel={panel} />
      </section>

      <section className="space-y-2 border-t border-border/70 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="shield-account-node-select"
            className="text-2xs font-medium text-muted-foreground"
          >
            {t('components.native-chat.composer.shield.accountNodeLabel', 'Route for this account')}
          </label>
          <select
            id="shield-account-node-select"
            data-testid="shield-account-node-select"
            disabled={saving}
            value={snapshot.account.boundNodeId ?? ''}
            onChange={(event) => void panel.bindAccount(event.target.value || null)}
            className="h-7 max-w-[190px] rounded-md border border-input bg-background px-2 text-2xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">
              {t('components.native-chat.composer.shield.followDefaultNode', 'Follow default')}
            </option>
            {snapshot.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.label} ({node.protocol.toUpperCase()})
              </option>
            ))}
          </select>
        </div>

        {snapshot.account.trustedExit && (
          <p
            data-testid="shield-account-trusted-exit"
            className="truncate font-mono text-3xs text-muted-foreground"
          >
            {t('components.native-chat.composer.shield.trustedExitPrefix', 'Trusted exit')}:{' '}
            {snapshot.account.trustedExit.ip} · {snapshot.account.trustedExit.country} ·{' '}
            {snapshot.account.trustedExit.asn}
          </p>
        )}

        <button
          type="button"
          data-testid="shield-toggle-node-manager"
          onClick={() => setNodesExpanded((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between rounded-md px-1 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          <span>
            {t('components.native-chat.composer.shield.manageNodes', 'Manage proxy routes')} (
            {snapshot.nodes.length})
          </span>
          {nodesExpanded ? (
            <ChevronDown className="size-3.5" aria-hidden />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden />
          )}
        </button>

        {nodesExpanded && (
          <TavroShieldNodeManager
            nodes={snapshot.nodes}
            saving={saving}
            autoConfiguring={autoConfiguring}
            testingNodeId={testingNodeId}
            onAutoConfigureProxy={panel.autoConfigureProxy}
            onUpsertNode={panel.upsertNode}
            onDeleteNode={panel.deleteNode}
            onTestNode={panel.testNode}
          />
        )}
      </section>
    </div>
  )
}
