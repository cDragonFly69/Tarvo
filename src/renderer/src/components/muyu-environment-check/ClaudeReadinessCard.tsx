import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  CLAUDE_TEST_MODELS,
  type ClaudeReadiness,
  type ClaudeTestModel
} from '../../../../shared/muyu/environment-check/claude-readiness'

async function openClaudeAction(
  action: 'start' | 'repair',
  model: ClaudeTestModel,
  account: boolean
) {
  const actions = await import('./claude-actions')
  if (action === 'start') {
    return actions.openClaudeChat(model)
  }
  actions.openClaudeRepair(account)
  return true
}

export function ClaudeReadinessCard({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  const messages = {
    signedIn: t('muyu.claude.signedIn', 'Signed in. Test a model to verify replies.'),
    signedOut: t('muyu.claude.signedOut', 'Sign in to Claude Code, then check again.'),
    missing: t('muyu.claude.missing', 'Install or update Claude Code and check its command path.'),
    auth: t('muyu.claude.auth', 'Check the API key or sign in again.'),
    quota: t(
      'muyu.claude.quota',
      'Check usage and billing. Wait for the limit to reset or switch accounts.'
    ),
    model: t('muyu.claude.model', 'Check model access or select another model.'),
    restricted: t(
      'muyu.claude.restricted',
      'Service unavailable in this region. Check Anthropic’s supported regions.'
    ),
    network: t('muyu.claude.network', 'Check proxy, DNS and certificates, then retry.'),
    service: t('muyu.claude.service', 'Service busy. Retry later.'),
    timeout: t('muyu.claude.timeout', 'Timed out. Check the network and retry.'),
    unknown: t('muyu.claude.unknown', 'No verified reply. Check the CLI and account, then retry.'),
    ready: t('muyu.claude.ready', 'Test reply verified for the selected model.')
  }
  const [model, setModel] = useState<ClaudeTestModel>('sonnet')
  const [result, setResult] = useState<ClaudeReadiness>()
  const [pending, setPending] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let current = true
    setPending(true)
    setConfirm(false)
    setFailed(false)
    void window.api.environmentCheck
      .checkClaude()
      .then(
        (value) => {
          if (current) {
            setResult(value)
          }
        },
        () => {
          if (current) {
            setResult({ status: 'unknown' })
          }
        }
      )
      .finally(() => {
        if (current) {
          setPending(false)
        }
      })
    return () => {
      current = false
    }
  }, [revision])
  const status = result?.status
  const account = status === 'auth' || status === 'signedOut' || status === 'quota'
  const canTest =
    status !== undefined &&
    status !== 'signedOut' &&
    status !== 'missing' &&
    status !== 'auth' &&
    status !== 'restricted' &&
    status !== 'quota'
  const ready = status === 'ready'
  async function act(action: 'test' | 'start' | 'repair') {
    setPending(true)
    setFailed(false)
    setConfirm(false)
    const operation =
      action === 'test'
        ? window.api.environmentCheck.checkClaude(model).then(setResult)
        : openClaudeAction(action, model, account).then((opened) => {
            if (opened) {
              onClose()
            } else {
              setFailed(true)
            }
          })
    await operation
      .catch(() => {
        if (action === 'test') {
          setResult({ status: 'unknown' })
        } else {
          setFailed(true)
        }
      })
      .finally(() => setPending(false))
  }
  return (
    <div className="space-y-2 bg-muted/30 px-3 py-3 text-xs">
      <div className="flex items-center gap-2">
        <strong className="font-medium">{t('muyu.claude.local', 'Local Claude Code')}</strong>
        {result?.version && <span className="text-muted-foreground">v{result.version}</span>}
        {ready && !pending && <CheckCircle2 className="size-4 text-status-success" aria-hidden />}
        <Button
          className="ml-auto"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => setRevision((n) => n + 1)}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
          {t('muyu.claude.inspect', 'Check login')}
        </Button>
      </div>
      <p role="status" className="text-muted-foreground">
        {pending
          ? t('muyu.claude.pending', 'Checking…')
          : failed
            ? t('muyu.claude.failed', 'Could not open. Select a local project and retry.')
            : status
              ? messages[status]
              : null}
      </p>
      {!pending && (
        <div className="flex flex-wrap items-center gap-2">
          {canTest && !confirm && (
            <select
              className="rounded-md border border-border bg-background px-2 py-1"
              aria-label={t('components.native-chat.composer.model', 'Model')}
              value={model}
              onChange={(event) => {
                const selected = CLAUDE_TEST_MODELS.find((value) => value === event.target.value)
                if (selected) {
                  setModel(selected)
                  setFailed(false)
                  if (ready || status === 'model') {
                    setResult({ status: 'signedIn', version: result?.version })
                  }
                }
              }}
            >
              {CLAUDE_TEST_MODELS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {confirm ? (
            <>
              <p className="w-full">
                {t(
                  'muyu.claude.cost',
                  'Send a short test to {{model}} using this account? This can incur charges or use quota.',
                  { model }
                )}
              </p>
              <Button size="sm" onClick={() => void act('test')}>
                {t('muyu.claude.send', 'Send test')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setConfirm(false)}>
                {t('muyu.claude.cancel', 'Cancel')}
              </Button>
            </>
          ) : (
            <>
              {ready && (
                <Button size="sm" onClick={() => void act('start')}>
                  {t('muyu.claude.start', 'Start Claude')}
                </Button>
              )}
              {canTest && (
                <Button
                  size="sm"
                  variant={ready ? 'outline' : 'default'}
                  onClick={() => setConfirm(true)}
                >
                  {t('muyu.claude.test', 'Test reply')}
                </Button>
              )}
              {!ready && (
                <Button size="sm" variant="outline" onClick={() => void act('repair')}>
                  {account
                    ? t('muyu.claude.account', 'Sign in or switch account')
                    : t('muyu.claude.settings', 'Proxy and CLI installation')}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
