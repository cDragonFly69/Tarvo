import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, RefreshCw, Settings2, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import type {
  ClaudeLeakHealthReport,
  ClaudeProxyGuardState,
  ManagedNetworkStatus
} from '../../../../../../shared/network/managed-network'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'

type ProtectionPreset = 'auto' | 'strict'

/**
 * 防泄漏的「强度」和「连接」是两件事，不能由同一个按钮决定。
 *
 * 旧实现里点「关闭」会把 claudeProxy.mode 写成 inherit —— 那不是"关掉保护"，
 * 那是"Claude 从此直连"。对 anyrouter / Kernex 这类必须走代理的来源，
 * 等于直接把连接打断，而用户点按钮时根本预期不到这一点。
 *
 * 现在只保留两个强度档，两者都保证 Claude 继续走代理：
 *   仅 Claude —— 只保护 Claude 的流量
 *   全局严格 —— 所有流量走代理且阻断直连
 * 需要彻底直连的场景，去设置 → 高级 → 网络里改，那里说清了代价。
 */
function presetFromStatus(status: ManagedNetworkStatus): ProtectionPreset {
  return status.settings.strictProxy ? 'strict' : 'auto'
}

/** 旧配置可能停在 inherit：需要迁回 auto；用户显式在设置里选 direct（如纯内网无代理）则保留。 */
function needsModeMigration(status: ManagedNetworkStatus): boolean {
  return status.settings.claudeProxy.mode === 'inherit'
}

export function ClaudeLeakProtectionChip(): React.JSX.Element | null {
  const t = useTranslate()
  const api = window.api?.settings?.managedNetwork
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<ManagedNetworkStatus | null>(null)
  const [health, setHealth] = useState<ClaudeLeakHealthReport | null>(null)
  const [liveGuardState, setLiveGuardState] = useState<ClaudeProxyGuardState | null>(null)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!api) {
      return
    }
    setChecking(true)
    setError(null)
    return (async () => {
      const [nextStatus, nextHealth] = await Promise.all([api.get(), api.healthCheck()])
      setStatus(nextStatus)
      setHealth(nextHealth)
    })()
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        setChecking(false)
      })
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!api?.onClaudeProxyGuardChange && !api?.getClaudeProxyGuardState) {
      return
    }
    let disposed = false
    const apply = (next: ClaudeProxyGuardState | undefined): void => {
      if (!disposed && next) {
        setLiveGuardState(next)
      }
    }
    const unsubscribe = api.onClaudeProxyGuardChange?.(apply)
    void api
      .getClaudeProxyGuardState?.()
      .then(apply)
      .catch(() => {})
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [api])

  // 一次性迁移：停在 inherit/direct 的配置会让 Claude 直连，需要代理的来源全断。
  // 这里自动扶回 auto，并把结果落到磁盘，避免下次重启又掉回死状态。
  const migrated = useRef(false)
  useEffect(() => {
    if (!api || !status || migrated.current || saving || !needsModeMigration(status)) {
      return
    }
    migrated.current = true
    void api
      .save({
        revision: status.revision,
        settings: {
          ...status.settings,
          claudeProxy: {
            ...status.settings.claudeProxy,
            mode: status.settings.claudeProxy.url.trim() ? 'proxy' : 'auto'
          }
        }
      })
      .then((next) => {
        setStatus(next)
        toast(
          translate(
            'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.bc571fbc96',
            'Claude proxy restored: direct connections cannot reach sources that require a proxy'
          )
        )
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
  }, [api, status, saving])

  useEffect(() => {
    if (open) {
      void load()
    }
  }, [open, load])

  if (!api) {
    return null
  }

  const preset = status ? presetFromStatus(status) : 'auto'
  const proxyItem = health?.items.find((item) => item.id === 'proxy')
  const proxyError = proxyItem?.status === 'error'
  const restartNeeded = status ? status.settings.strictProxy !== status.protectionActive : false

  const applyPreset = async (nextPreset: ProtectionPreset): Promise<void> => {
    if (!status || saving) {
      return
    }
    setSaving(true)
    setError(null)
    return (async () => {
      const detectedUrl =
        status.settings.proxyUrl ||
        status.settings.claudeProxy.url ||
        health?.resolvedProxy ||
        'http://127.0.0.1:7890'
      const nextSettings =
        nextPreset === 'strict'
          ? {
              ...status.settings,
              strictProxy: true,
              proxyUrl: detectedUrl,
              claudeProxy: {
                mode: 'auto' as const,
                url: status.settings.claudeProxy.url
              }
            }
          : {
              ...status.settings,
              strictProxy: false,
              claudeProxy: {
                // 有明确地址就用 proxy：连同私有网段一起交给代理，
                // 经代理/VPN 才能到达的局域网网关才连得上。
                mode: (status.settings.claudeProxy.url.trim() ? 'proxy' : 'auto') as
                  | 'proxy'
                  | 'auto',
                url: status.settings.claudeProxy.url
              }
            }
      const saved = await api.save({ revision: status.revision, settings: nextSettings })
      setStatus(saved)
      const nextHealth = await api.healthCheck()
      setHealth(nextHealth)
    })()
      .catch((cause: unknown) => {
        const msg = cause instanceof Error ? cause.message : String(cause)
        setError(msg)
        toast.error(msg)
      })
      .finally(() => {
        setSaving(false)
      })
  }

  const openNetworkSettings = (): void => {
    setOpen(false)
    const { openSettingsPage, openSettingsTarget } = useAppStore.getState()
    openSettingsPage()
    openSettingsTarget({ pane: 'advanced', repoId: null, sectionId: 'managed-network' })
  }

  const copyFix = (id: string, command: string): void => {
    void navigator.clipboard.writeText(command).then(() => {
      setCopiedId(id)
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1_500)
    })
  }

  const isDirectMode = status?.settings.claudeProxy.mode === 'direct'
  const proxyStalled = (liveGuardState ?? health?.proxyGuard)?.blocked === true
  const showProxyAlert = (proxyError || proxyStalled) && !isDirectMode
  const label = isDirectMode
    ? '直连模式'
    : proxyStalled
      ? '已拦住请求'
      : proxyError
        ? '代理离线'
        : preset === 'strict'
          ? '全局防泄漏'
          : '防泄漏已开'

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant={showProxyAlert ? 'ghost-destructive' : 'ghost-muted'}
          aria-label={t(
            'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.adeb7ce41c',
            'Claude leak protection'
          )}
          className="h-6 gap-1 rounded-md px-1.5 text-2xs font-medium text-chat-foreground-faint hover:bg-accent hover:text-chat-foreground dark:hover:bg-accent/50"
        >
          <span className="inline-flex items-center gap-1">
            {showProxyAlert ? (
              <ShieldAlert className="size-3.5" aria-hidden />
            ) : (
              <ShieldCheck className="size-3.5" aria-hidden />
            )}
            <span>{label}</span>
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={8}
        className="w-84 space-y-3 p-3 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-medium text-foreground">
              {t(
                'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.adeb7ce41c',
                'Claude leak protection'
              )}
            </p>
            <p className="text-2xs text-muted-foreground">
              {health?.resolvedProxy
                ? t(
                    'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.8d6ef063f3',
                    'Upstream proxy: {{value0}}',
                    { value0: health.resolvedProxy }
                  )
                : t(
                    'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.22236460a6',
                    'No upstream proxy detected (direct connections blocked)'
                  )}
            </p>
            <p className="mt-0.5 text-2xs text-muted-foreground/80">
              {t(
                'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.99b5b38be7',
                'Both modes route Claude through a proxy. For direct connections, open Settings → Advanced → Network.'
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={checking}
              aria-label={t(
                'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.4d41381170',
                'Check again'
              )}
              onClick={() => void load()}
            >
              <RefreshCw className={cn('size-3.5', checking && 'animate-spin')} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t('common.close', 'Close')}
              title={t('common.close', 'Close')}
              data-testid="claude-leak-close-btn"
              onClick={() => setOpen(false)}
              className="size-7 shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-md bg-muted/60 p-1">
          {(
            [
              ['auto', '仅 Claude'],
              ['strict', '全局严格']
            ] as const
          ).map(([id, title]) => (
            <button
              key={id}
              type="button"
              disabled={saving || !status}
              onClick={() => void applyPreset(id)}
              className={cn(
                'cursor-pointer rounded px-2 py-1 text-center text-2xs font-medium transition-colors disabled:opacity-50',
                preset === id
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {title}
            </button>
          ))}
        </div>

        {restartNeeded && (
          <p className="rounded-md bg-muted/60 px-2 py-1.5 text-2xs text-muted-foreground">
            {t(
              'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.4eb4621e14',
              'Restart Tavro after changing global strict mode to update Chromium DNS and QUIC settings.'
            )}
          </p>
        )}

        {error && (
          <p role="alert" className="text-2xs text-destructive">
            {error}
          </p>
        )}

        {health && (
          <ul className="space-y-2 border-t border-border pt-2.5">
            {health.items.map((item) => (
              <li key={item.id} className="space-y-1">
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden
                    className={cn(
                      'mt-1 size-1.5 shrink-0 rounded-full',
                      item.status === 'ok'
                        ? 'bg-status-success'
                        : item.status === 'error'
                          ? 'bg-destructive'
                          : 'bg-status-warning'
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{item.summary}</p>
                    {item.detail && (
                      <p className="text-2xs leading-4 text-muted-foreground">{item.detail}</p>
                    )}
                  </div>
                </div>
                {item.fixCommand && (
                  <div className="ml-3.5 flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-1 font-mono text-2xs">
                    <span className="min-w-0 flex-1 truncate">{item.fixCommand}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t(
                        'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.74cf266bd6',
                        'Copy repair command'
                      )}
                      onClick={() => copyFix(item.id, item.fixCommand!)}
                    >
                      {copiedId === item.id ? (
                        <Check className="size-3 text-status-success" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-between border-t border-border pt-2">
          <span className="text-2xs text-muted-foreground">
            {t(
              'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.269c712219',
              'Connect directly to local Kernex'
            )}
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={openNetworkSettings}>
            <Settings2 className="size-3.5" aria-hidden />
            {t(
              'auto.components.native.chat.composer.controls.ClaudeLeakProtectionChip.656471851f',
              'Network settings'
            )}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
