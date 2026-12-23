import { ExternalLink, Loader2 } from 'lucide-react'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { GROK_CLI_INSTALL_COMMAND } from '../../../../../../shared/agent-accounts/grok/grok-managed-accounts'

/** Shown while `grok login` waits for the browser sign-in to finish. */
export function GrokLoginProgress({
  loginLink,
  onCancel
}: {
  loginLink: string | null
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-grok-login-progress=""
      className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/25 px-3.5 py-3"
    >
      <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-medium">
          {t('grokAccounts.login.waiting', 'Waiting for you to finish signing in…')}
        </p>
        <p className="text-[11px] text-muted-foreground">
          {t(
            'grokAccounts.login.instructions',
            'Your browser should open to the Grok sign-in page. Finish signing in there, then come back here — the account appears on its own.'
          )}
        </p>
        {loginLink ? (
          <a
            href={loginLink}
            target="_blank"
            onClick={openAppHttpLinkFromAnchor}
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
          >
            {t('grokAccounts.login.openLink', 'Open sign-in page')}
            <ExternalLink className="size-3" />
          </a>
        ) : null}
      </div>
      <Button variant="outline" size="xs" onClick={onCancel}>
        {t('grokAccounts.login.cancel', 'Cancel sign-in')}
      </Button>
    </div>
  )
}

/** Plain-language install guidance when the Grok command-line tool is missing. */
export function GrokCliMissingNotice(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-grok-cli-missing=""
      className="space-y-1.5 rounded-xl border border-border/60 bg-muted/25 px-3.5 py-3"
    >
      <p className="text-xs font-medium">
        {t('grokAccounts.cliMissing.title', 'Grok tool is not installed yet')}
      </p>
      <p className="text-[11px] text-muted-foreground">
        {t(
          'grokAccounts.cliMissing.body',
          'Tavro needs the Grok command-line tool to sign you in. Install it once by pasting this command in a terminal, then press Add account again:'
        )}
      </p>
      <code className="block select-all rounded-md bg-muted px-2 py-1 font-mono text-[11px]">
        {GROK_CLI_INSTALL_COMMAND}
      </code>
    </div>
  )
}
