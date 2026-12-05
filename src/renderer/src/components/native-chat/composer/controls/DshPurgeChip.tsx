/**
 * DSH Purge 入口 —— 只存在于 DeepSeek Harness 的输入框里，别的智能体连控件都没有。
 *
 * 两种形态：没装插件时是「安装」，装了以后是三个动作（刷新状态 / 应用清洗 / 回滚还原）。
 * 装什么由 offer 决定（见 shared/dsh-purge/dsh-purge-provision-offer）：现在读本地
 * offer.json，以后 Kernex 把同一份结构递过来即可，Tavro 不用改。
 */
import { useCallback, useEffect, useState } from 'react'
import { Wrench } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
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

export function DshPurgeChip({ agent }: { agent?: string }): React.JSX.Element | null {
  const t = useTranslate()
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [open, setOpen] = useState(false)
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
      try {
        setResult(await api[action]())
        if (action === 'install') {
          await refreshState()
        }
      } catch (cause: unknown) {
        setResult({
          ok: false,
          code: 'cli_failed',
          message: cause instanceof Error ? cause.message : String(cause)
        })
      } finally {
        setBusy(null)
      }
    },
    [refreshState, t]
  )

  // 第一层隔离：不是 dsh 会话，这个控件根本不存在。
  if (agent !== AGENT_DSH) {
    return null
  }

  const installed = state?.installed === true
  const output = result === null ? null : result.ok ? result.output : result.message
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
          <PopoverContent align="end" side="top" sideOffset={8} className="w-auto">
            <div className="flex flex-col gap-2">
              {installed ? (
                <div className="flex items-center gap-1.5">
                  {(['status', 'apply', 'revert'] as const).map((action) => (
                    <button
                      key={action}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void run(action)}
                      className="cursor-pointer rounded-md border border-border bg-secondary/60 px-2.5 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === action ? '…' : ACTION_LABEL[action]}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex max-w-[22rem] flex-col gap-1.5">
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
              {output !== null && (
                <pre
                  role="status"
                  className={
                    result?.ok
                      ? 'scrollbar-sleek max-h-[60vh] overflow-auto rounded border border-border bg-muted/40 p-2 font-mono text-2xs leading-4 whitespace-pre'
                      : 'scrollbar-sleek max-h-[60vh] overflow-auto rounded border border-destructive/40 bg-destructive/10 p-2 font-mono text-2xs leading-4 text-destructive whitespace-pre'
                  }
                >
                  {output || '-'}
                </pre>
              )}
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
