import { CheckCircle2, ChevronRight, Download, Loader2, RefreshCw } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { agentCliProductName } from '@/components/agent-cli-update/agent-cli-product-name'
import type {
  AgentCliInstallSource,
  AgentCliInventoryEntry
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
  checking: boolean
  lastCheckedAt: number | null
  onCheckNow: () => void
  onUpdateRow: (row: AgentCliUpdateRow) => void
  onUpdateAll: () => void
  onDownloadAppUpdate: () => void
  onInstallAppUpdate: () => void
  onOpenSettings: () => void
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
          <span
            className={cn(
              'shrink-0 rounded-full px-2 py-0.5 text-3xs font-semibold tabular-nums',
              totalUpdates > 0
                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            )}
          >
            {totalUpdates > 0 ? `${totalUpdates} 项可更新` : '均已最新'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {startableCount > 1 ? (
            <Button type="button" variant="default" size="xs" onClick={props.onUpdateAll}>
              全部更新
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
            {props.checking ? '检查中…' : '检查更新'}
          </Button>
        </div>
      </div>

      <div className="max-h-[62vh] space-y-3 overflow-y-auto px-3 py-3 scrollbar-sleek">
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-1 text-3xs font-semibold text-muted-foreground">
            <span>应用本体</span>
            <span>Tavro Desktop</span>
          </div>
          <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-card/70 px-2.5 py-2">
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
              <Button type="button" variant="outline" size="xs" onClick={props.onDownloadAppUpdate}>
                <Download className="size-3" />v{props.updateStatus.version}
              </Button>
            ) : props.updateStatus.state === 'downloading' ? (
              <span className="inline-flex items-center gap-1 text-2xs text-muted-foreground tabular-nums">
                <Loader2 className="size-3 animate-spin" />
                {Math.round(props.updateStatus.percent)}%
              </span>
            ) : props.updateStatus.state === 'downloaded' ? (
              <Button type="button" variant="default" size="xs" onClick={props.onInstallAppUpdate}>
                重启更新
              </Button>
            ) : (
              <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-3xs font-medium text-emerald-600 dark:text-emerald-400">
                最新
              </span>
            )}
          </div>
        </section>

        {rows.length > 0 ? (
          <section className="space-y-1.5">
            <div className="flex items-center justify-between px-1 text-3xs font-semibold text-muted-foreground">
              <span>可更新的 CLI</span>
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
            <span>已安装 · 最新版本</span>
            {upToDateInstalled.length > 0 ? (
              <span className="tabular-nums">{upToDateInstalled.length} 项</span>
            ) : null}
          </div>
          {props.checking && props.installed.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-2xs text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span>正在检测本机已安装的 Claude / Codex / Antigravity 等 CLI 版本…</span>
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
                    最新
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-2xs text-muted-foreground">
              <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
              <span>当前已安装的 Agent CLI 均为最新版本。</span>
            </div>
          )}
        </section>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-muted/25 px-3.5 py-2 text-2xs text-muted-foreground">
        <span className="truncate tabular-nums">
          {props.lastCheckedAt
            ? `上次检查 ${formatCheckTime(props.lastCheckedAt)}`
            : '点击右上角可随时刷新'}
        </span>
        <button
          type="button"
          onClick={props.onOpenSettings}
          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>设置中查看</span>
          <ChevronRight className="size-3" />
        </button>
      </div>
    </div>
  )
}
