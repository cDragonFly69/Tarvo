import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  ScrollText
} from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { agentCliProductName } from '@/components/agent-cli-update/agent-cli-product-name'
import type {
  AgentCliInstallSource,
  AgentCliInventoryEntry,
  AgentCliUpdateAgent
} from '../../../../../shared/agent-launch/installation/agent-cli-update'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'
import {
  AgentCliUpdateList,
  agentCliUpdateStartable,
  type AgentCliUpdateGroup,
  type AgentCliUpdateRow
} from './AgentCliUpdateList'

function formatCheckTime(timestamp: number): string {
  const d = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function sourceBadgeLabel(source: AgentCliInstallSource): string {
  switch (source) {
    case 'native':
      return '原生'
    case 'npm':
      return 'npm'
    case 'homebrew':
      return 'Homebrew'
    case 'winget':
      return 'WinGet'
    case 'other':
      return 'CLI'
  }
}

function shortAppVersion(raw: string | null): string {
  if (!raw || raw === 'unknown') {
    return '本地开发版'
  }
  const base = raw.split('-local.')[0]
  return raw.includes('-local.') ? `v${base} · 本地` : `v${raw}`
}

export function AgentCliUpdateCenterBody(props: {
  appVersion: string | null
  updateStatus: UpdateStatus
  groups: readonly AgentCliUpdateGroup[]
  installed: readonly AgentCliInventoryEntry[]
  restartRequiredAgents?: readonly AgentCliUpdateAgent[]
  checking: boolean
  checkError?: string | null
  lastCheckedAt: number | null
  onCheckNow: () => void
  onUpdateRow: (row: AgentCliUpdateRow) => void
  onUpdateAll: () => void
  onDownloadAppUpdate: () => void
  onInstallAppUpdate: () => void
  onRestartApp?: () => void
  onOpenSettings: () => void
  onOpenChangelog?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const rows = props.groups.flatMap((group) => group.rows)
  const startableCount = rows.filter(agentCliUpdateStartable).length
  const listedUpdateAgents = new Set(rows.map((row) => row.agent))
  const upToDateInstalled = props.installed.filter((entry) => !listedUpdateAgents.has(entry.agent))
  const appHasUpdate =
    props.updateStatus.state === 'available' || props.updateStatus.state === 'downloaded'
  const totalUpdates = rows.length + (appHasUpdate ? 1 : 0)

  return (
    <div data-agent-cli-update-center="" className="flex flex-col text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-foreground">
            {t('agentCliUpdate.centerTitle', '更新中心')}
          </span>
          {totalUpdates > 0 ? (
            <span
              data-update-header-badge="updates"
              className="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-3xs font-semibold tabular-nums text-sky-600 dark:text-sky-400"
            >
              {t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.319c6e9155',
                '{{value0}} updates available',
                { value0: totalUpdates }
              )}
            </span>
          ) : props.checking ||
            props.updateStatus.state === 'checking' ||
            props.updateStatus.state === 'error' ||
            Boolean(props.checkError) ? null : (
            <span
              data-update-header-badge="up-to-date"
              className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-3xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400"
            >
              {t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.a693f89572',
                'Everything is up to date'
              )}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {startableCount > 1 ? (
            <Button type="button" variant="default" size="xs" onClick={props.onUpdateAll}>
              {t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.f792bff3ed',
                'Update all'
              )}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={props.checking}
            onClick={props.onCheckNow}
          >
            <RefreshCw className={cn('size-3', props.checking && 'animate-spin')} />
            {props.checking
              ? t(
                  'auto.components.status.bar.updates.AgentCliUpdateCenterBody.4c6f353e60',
                  'Checking…'
                )
              : t(
                  'auto.components.status.bar.updates.AgentCliUpdateCenterBody.2be051a035',
                  'Check for updates'
                )}
          </Button>
        </div>
      </div>

      {props.checkError ? (
        <div
          data-update-check-error=""
          role="alert"
          className="flex items-start gap-2 border-b border-destructive/20 bg-destructive/5 px-3.5 py-2 text-2xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            {t('agentCliUpdate.checkFailed', 'Update check failed')} · {props.checkError}
          </span>
        </div>
      ) : null}

      <div className="max-h-[62vh] space-y-3 overflow-y-auto px-3 py-3 scrollbar-sleek">
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-1 text-3xs font-semibold text-muted-foreground">
            <span>
              {t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.a27fc9f89a',
                'Application'
              )}
            </span>
            <span>Tavro Desktop</span>
          </div>
          <div
            data-update-app-state={props.updateStatus.state}
            className="rounded-lg border border-border/70 bg-card/70 px-2.5 py-2"
          >
            <div className="flex items-center gap-2.5">
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/12 text-xs font-bold text-primary">
                T
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-foreground">Tavro</div>
                <div className="truncate font-mono text-2xs text-muted-foreground tabular-nums">
                  {shortAppVersion(props.appVersion)}
                </div>
              </div>
              {props.updateStatus.state === 'available' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={props.onDownloadAppUpdate}
                >
                  <Download className="size-3" />v{props.updateStatus.version}
                </Button>
              ) : props.updateStatus.state === 'checking' ? (
                <span
                  data-update-app-status="checking"
                  className="inline-flex shrink-0 items-center gap-1 text-2xs font-medium text-muted-foreground"
                >
                  <Loader2 className="size-3 animate-spin" aria-hidden />
                  {t(
                    'auto.components.status.bar.updates.AgentCliUpdateCenterBody.4c6f353e60',
                    'Checking…'
                  )}
                </span>
              ) : props.updateStatus.state === 'error' ? (
                <span
                  data-update-app-status="error"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive/12 px-2 py-0.5 text-3xs font-medium text-destructive"
                >
                  <AlertCircle className="size-3" aria-hidden />
                  {t('agentCliUpdate.checkFailed', 'Update check failed')}
                </span>
              ) : props.updateStatus.state === 'downloading' ? (
                <span className="inline-flex items-center gap-1 text-2xs font-medium text-primary tabular-nums">
                  <Loader2 className="size-3 animate-spin" />
                  {Math.round(props.updateStatus.percent)}%
                </span>
              ) : props.updateStatus.state === 'downloaded' ? (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  onClick={props.onInstallAppUpdate}
                >
                  {t(
                    'auto.components.status.bar.updates.AgentCliUpdateCenterBody.16b11dd16b',
                    'Restart to install'
                  )}
                </Button>
              ) : (
                <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-3xs font-medium text-emerald-600 dark:text-emerald-400">
                  {t(
                    'auto.components.status.bar.updates.AgentCliUpdateCenterBody.1ae45fd351',
                    'Up to date'
                  )}
                </span>
              )}
            </div>
            {props.updateStatus.state === 'downloading' ? (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted/80">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-200"
                  style={{ width: `${Math.max(4, Math.round(props.updateStatus.percent))}%` }}
                />
              </div>
            ) : null}
            {props.updateStatus.state === 'error' ? (
              <div data-update-app-error="" className="mt-2 break-words text-2xs text-destructive">
                {props.updateStatus.message}
              </div>
            ) : null}
          </div>
        </section>

        {props.restartRequiredAgents &&
        props.restartRequiredAgents.length > 0 &&
        props.onRestartApp ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-foreground">
                {t('agentCliUpdate.restartRequiredTitle', 'Restart to apply CLI updates')}
              </div>
              <div className="truncate text-2xs text-muted-foreground">
                {props.restartRequiredAgents
                  .map((agent) => agentCliProductName(agent, t, 'short'))
                  .join(' · ')}
              </div>
            </div>
            <Button type="button" variant="default" size="xs" onClick={props.onRestartApp}>
              {t('agentCliUpdate.restartNow', 'Restart now')}
            </Button>
          </div>
        ) : null}

        {rows.length > 0 ? (
          <section className="space-y-1.5">
            <div className="flex items-center justify-between px-1 text-3xs font-semibold text-muted-foreground">
              <span>
                {t(
                  'auto.components.status.bar.updates.AgentCliUpdateCenterBody.82b6752a6b',
                  'CLI updates available'
                )}
              </span>
              <span className="tabular-nums">{rows.length} 项</span>
            </div>
            <div className="rounded-lg border border-border/70 bg-card/70">
              <AgentCliUpdateList
                groups={props.groups}
                onUpdate={props.onUpdateRow}
                onUpdateAll={props.onUpdateAll}
              />
            </div>
          </section>
        ) : null}

        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-1 text-3xs font-semibold text-muted-foreground">
            <span>
              {t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.86605cd6a6',
                'Installed · Up to date'
              )}
            </span>
            {upToDateInstalled.length > 0 ? (
              <span className="tabular-nums">{upToDateInstalled.length} 项</span>
            ) : null}
          </div>
          {props.checking && props.installed.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-2xs text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span>
                {t(
                  'auto.components.status.bar.updates.AgentCliUpdateCenterBody.8f2d9b62a5',
                  'Checking installed Claude, Codex, Antigravity, and other CLI versions…'
                )}
              </span>
            </div>
          ) : upToDateInstalled.length > 0 ? (
            <div className="divide-y divide-border/60 rounded-lg border border-border/70 bg-card/70">
              {upToDateInstalled.map((entry) => (
                <div
                  key={entry.agent}
                  title={entry.program}
                  className="flex items-center gap-2.5 px-2.5 py-2"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted/60">
                    <AgentIcon agent={entry.agent} size={14} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-foreground">
                        {agentCliProductName(entry.agent, t, 'short')}
                      </span>
                      <span className="shrink-0 rounded bg-muted/80 px-1.5 py-px text-3xs text-muted-foreground">
                        {sourceBadgeLabel(entry.installSource)}
                      </span>
                    </div>
                    <div className="truncate font-mono text-2xs text-muted-foreground tabular-nums">
                      v{entry.installedVersion}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-3xs font-medium text-emerald-600 dark:text-emerald-400">
                    {t(
                      'auto.components.status.bar.updates.AgentCliUpdateCenterBody.1ae45fd351',
                      'Up to date'
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-2xs text-muted-foreground">
              <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
              <span>
                {t(
                  'auto.components.status.bar.updates.AgentCliUpdateCenterBody.da0e590bdd',
                  'All installed agent CLIs are up to date.'
                )}
              </span>
            </div>
          )}
        </section>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-muted/25 px-3.5 py-2 text-2xs text-muted-foreground">
        <span className="truncate tabular-nums">
          {props.lastCheckedAt
            ? t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.39ae6791b5',
                'Last checked {{value0}}',
                { value0: formatCheckTime(props.lastCheckedAt) }
              )
            : t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.bf3759c71a',
                'Refresh using the button in the upper right'
              )}
        </span>
        <div className="flex shrink-0 items-center gap-3">
          {props.onOpenChangelog ? (
            <button
              type="button"
              data-update-center-changelog=""
              onClick={props.onOpenChangelog}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ScrollText className="size-3" aria-hidden />
              <span>{t('updates.center.viewChangelog', 'Changelog')}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={props.onOpenSettings}
            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>
              {t(
                'auto.components.status.bar.updates.AgentCliUpdateCenterBody.2e3c14e281',
                'View in settings'
              )}
            </span>
            <ChevronRight className="size-3" />
          </button>
        </div>
      </div>
    </div>
  )
}
