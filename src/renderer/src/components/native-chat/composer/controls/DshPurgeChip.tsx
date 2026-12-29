/**
 * DSH Purge 入口 —— 只存在于 DeepSeek Harness 的输入框里，别的智能体连控件都没有。
 *
 * 两种形态：没装插件时是「安装」，装了以后是三个动作（刷新状态 / 应用清洗 / 回滚还原）。
 * 装什么由 offer 决定（见 shared/dsh-purge/dsh-purge-provision-offer）：现在读本地
 * offer.json，以后 Kernex 把同一份结构递过来即可，Tavro 不用改。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Wrench, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatCopyButton } from '../../messages/actions/NativeChatCopyButton'
import type {
  DshPurgeProvisionState,
  DshPurgeResult
} from '../../../../../../preload/api/dsh-purge/dsh-purge-api'

const AGENT_DSH = 'dsh'

type Action = 'status' | 'apply' | 'revert'

const ACTION_LABEL: Record<Action, string> = {
  status: '刷新状态',
  apply: '应用清洗',
  revert: '回滚还原'
}

type ParsedDshPurgeOutput = {
  headline: string | null
  meta: { label: string; value: string }[]
  plugins: string[]
  raw: string
}

function parseDshPurgeOutput(raw: string): ParsedDshPurgeOutput {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const meta: { label: string; value: string }[] = []
  const plugins: string[] = []
  let headline: string | null = null
  let pluginRoot: string | null = null

  for (const line of lines) {
    if (!headline && /^dsh-purge\b/i.test(line)) {
      headline = line
      continue
    }
    const rootMatch = line.match(/^(?:插件根|plugin root)[^/]*(\/.+)$/i)
    if (rootMatch?.[1]) {
      pluginRoot = rootMatch[1].trim()
      continue
    }
    const kv = line.match(/^(宿主|DSH HOME|桌面安装|状态|结果)[^:\s]*[:\s]+(.+)$/i)
    if (kv?.[1] && kv[2]) {
      meta.push({ label: kv[1].trim(), value: kv[2].trim() })
      continue
    }
    const pluginMatch = line.match(/^([a-z0-9-]+)\s+(\/.+)$/i)
    if (pluginMatch?.[1] && pluginMatch[2]) {
      const shortPath =
        pluginRoot && pluginMatch[2].startsWith(pluginRoot)
          ? pluginMatch[2].slice(pluginRoot.length).replace(/^\/+/, '')
          : pluginMatch[2]
      plugins.push(`${pluginMatch[1]}  ${shortPath}`)
    }
  }

  return { headline, meta, plugins, raw }
}

export function DshPurgeChip({ agent }: { agent?: string }): React.JSX.Element | null {
  const t = useTranslate()
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [open, setOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [result, setResult] = useState<DshPurgeResult | null>(null)
  const [busy, setBusy] = useState<Action | 'install' | null>(null)
  const [state, setState] = useState<DshPurgeProvisionState | null>(null)

  const enabled = settings?.dshPurgeEnabled === true

  const refreshState = useCallback(async (): Promise<void> => {
    const api = window.api?.dshPurge
    if (!api) {
      return
    }
    const next = await api.state()
    if ('installed' in next) {
      setState(next)
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      setState(null)
      return
    }
    void refreshState()
  }, [enabled, refreshState])

  const run = useCallback(
    async (action: Action | 'install'): Promise<void> => {
      const api = window.api?.dshPurge
      if (!api) {
        setResult({
          ok: false,
          code: 'cli_failed',
          message: t('components.native-chat.composer.dshPurgeDesktopOnly', 'Desktop only.')
        })
        return
      }
      setBusy(action)
      return (async () => {
        setResult(await api[action]())
        setDetailsOpen(false)
        if (action === 'install') {
          await refreshState()
        }
      })()
        .catch((cause: unknown) => {
          setResult({
            ok: false,
            code: 'cli_failed',
            message: cause instanceof Error ? cause.message : String(cause)
          })
        })
        .finally(() => {
          setBusy(null)
        })
    },
    [refreshState, t]
  )

  const output = result === null ? null : result.ok ? result.output : result.message
  const parsed = useMemo(
    () => (result?.ok && output ? parseDshPurgeOutput(output) : null),
    [output, result]
  )

  // 第一层隔离：不是 dsh 会话，这个控件根本不存在。
  if (agent !== AGENT_DSH) {
    return null
  }

  const installed = state?.installed === true
  const offer = state?.offer ?? null

  return (
    <div className="flex items-center gap-1.5 rounded-md border border-border bg-secondary/40 py-0.5 pl-1.5 pr-2 text-secondary-foreground">
      <Wrench className="size-3.5 shrink-0" aria-hidden />
      <span className="text-2xs font-medium">
        {t('components.native-chat.composer.dshPurge', 'DSH Purge')}
      </span>
      {enabled ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-dsh-purge-actions=""
              aria-label={t('components.native-chat.composer.dshPurgeActions', 'DSH Purge actions')}
              className="cursor-pointer rounded border border-border bg-secondary px-1 text-2xs leading-4 text-secondary-foreground hover:bg-accent hover:text-accent-foreground"
            >
              …
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            side="top"
            sideOffset={8}
            className="w-[24rem] max-w-[calc(100vw-2rem)] p-3"
          >
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Wrench className="size-3.5 text-muted-foreground" aria-hidden />
                  <span className="text-xs font-medium text-foreground">DSH Purge</span>
                  {result !== null ? (
                    <span
                      className={
                        result.ok
                          ? 'rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-3xs font-medium text-emerald-400'
                          : 'rounded-full bg-destructive/15 px-1.5 py-0.5 text-3xs font-medium text-destructive'
                      }
                    >
                      {result.ok
                        ? t(
                            'auto.components.native.chat.composer.controls.DshPurgeChip.4419d50b00',
                            'Healthy'
                          )
                        : t(
                            'auto.components.native.chat.composer.controls.DshPurgeChip.c8960d95c3',
                            'Failed'
                          )}
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {output ? <NativeChatCopyButton text={output} className="size-5" /> : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('common.close', 'Close')}
                    title={t('common.close', 'Close')}
                    data-testid="dsh-purge-close-btn"
                    onClick={() => setOpen(false)}
                    className="size-7 shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden />
                  </Button>
                </div>
              </div>

              {installed ? (
                <div className="flex items-center gap-1.5">
                  {(['apply', 'status', 'revert'] as const).map((action) => (
                    <button
                      key={action}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void run(action)}
                      className={
                        action === 'apply'
                          ? 'cursor-pointer rounded-md border border-primary/40 bg-primary/15 px-2.5 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50'
                          : 'cursor-pointer rounded-md border border-border bg-secondary/60 px-2.5 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50'
                      }
                    >
                      {busy === action ? '…' : ACTION_LABEL[action]}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <p className="text-2xs text-foreground">
                    {offer
                      ? t(
                          'components.native-chat.composer.dshPurgeNotInstalled',
                          '{{name}} {{version}} is not installed',
                          { name: offer.displayName, version: offer.version }
                        )
                      : t(
                          'components.native-chat.composer.dshPurgeNoOffer',
                          'Not installed: no install offer yet (wait for the provider, or drop ~/.dsh/dsh-purge/offer.json).'
                        )}
                  </p>
                  {state?.offerError ? (
                    <p className="text-2xs text-destructive">{state.offerError}</p>
                  ) : null}
                  {offer ? (
                    <>
                      <p className="text-2xs text-muted-foreground">
                        {t(
                          'components.native-chat.composer.dshPurgeLicense',
                          'License: {{license}}',
                          {
                            license: offer.license.summary
                              ? `${offer.license.name} — ${offer.license.summary}`
                              : offer.license.name
                          }
                        )}
                      </p>
                      <p className="text-2xs text-muted-foreground">
                        {t('components.native-chat.composer.dshPurgeSteps', 'Steps: {{steps}}', {
                          steps: offer.steps.join(' → ')
                        })}
                      </p>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void run('install')}
                        className="cursor-pointer self-start rounded-md border border-border bg-secondary/60 px-2.5 py-1 text-2xs font-medium text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy === 'install'
                          ? '…'
                          : t('components.native-chat.composer.dshPurgeInstall', 'Install locally')}
                      </button>
                    </>
                  ) : null}
                </div>
              )}

              {result !== null && !result.ok ? (
                <p
                  role="status"
                  className="break-words rounded-md border border-destructive/40 bg-destructive/10 p-2 font-mono text-2xs leading-4 whitespace-pre-wrap text-destructive"
                >
                  {result.message}
                </p>
              ) : parsed !== null ? (
                <div
                  role="status"
                  className={
                    result?.ok
                      ? 'flex flex-col gap-1.5 rounded-md border border-border bg-muted/35 p-2 text-2xs'
                      : 'flex flex-col gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-2xs text-destructive'
                  }
                >
                  {parsed.meta.length > 0 || parsed.plugins.length > 0 ? (
                    <div className="flex flex-col gap-1">
                      {parsed.meta.slice(0, 3).map((item) => (
                        <div key={item.label} className="flex items-baseline justify-between gap-2">
                          <span className="shrink-0 text-muted-foreground">{item.label}</span>
                          <span className="min-w-0 truncate font-mono text-foreground">
                            {item.value}
                          </span>
                        </div>
                      ))}
                      {parsed.plugins.length > 0 ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="shrink-0 text-muted-foreground">
                            {t(
                              'auto.components.native.chat.composer.controls.DshPurgeChip.9d6ab45576',
                              'Check plugins'
                            )}
                          </span>
                          <span className="font-mono text-foreground">
                            {parsed.plugins.length} 项
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="break-words font-mono leading-4">{parsed.raw || '-'}</p>
                  )}

                  {parsed.plugins.length > 0 || parsed.meta.length > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setDetailsOpen((prev) => !prev)}
                        className="mt-0.5 flex cursor-pointer items-center gap-1 self-start text-2xs text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {detailsOpen ? (
                          <ChevronDown className="size-3" />
                        ) : (
                          <ChevronRight className="size-3" />
                        )}
                        <span>
                          {detailsOpen
                            ? t(
                                'auto.components.native.chat.composer.controls.DshPurgeChip.ec2d65457d',
                                'Hide detailed paths'
                              )
                            : parsed.plugins.length > 0
                              ? t(
                                  'auto.components.native.chat.composer.controls.DshPurgeChip.bb05ebd8f2',
                                  'View detailed logs ({{value0}} entries)',
                                  { value0: parsed.plugins.length }
                                )
                              : t(
                                  'auto.components.native.chat.composer.controls.DshPurgeChip.6c1fe82f71',
                                  'View detailed logs'
                                )}
                        </span>
                      </button>
                      {detailsOpen ? (
                        <pre className="scrollbar-sleek max-h-52 overflow-auto rounded border border-border/70 bg-background/60 p-2 font-mono text-2xs leading-4 text-muted-foreground whitespace-pre-wrap break-all">
                          {parsed.plugins.length > 0 ? parsed.plugins.join('\n') : parsed.raw}
                        </pre>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
      <Switch
        size="compact"
        aria-label={t('components.native-chat.composer.dshPurgeToggle', 'DSH Purge toggle')}
        checked={enabled}
        onCheckedChange={(next) => {
          void updateSettings({ dshPurgeEnabled: next })
        }}
      />
    </div>
  )
}
