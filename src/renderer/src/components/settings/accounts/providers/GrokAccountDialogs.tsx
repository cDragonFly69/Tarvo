import { useState } from 'react'
import type { GrokManagedAccountSummary } from '../../../../../../shared/agent-accounts/grok/grok-managed-accounts'
import { MANAGED_ACCOUNT_DISPLAY_NAME_MAX_LENGTH } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { Input } from '../../../ui/input'

export function GrokRenameDialog({
  target,
  onClose,
  onSave
}: {
  target: GrokManagedAccountSummary | null
  onClose: () => void
  onSave: (displayName: string | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [value, setValue] = useState('')
  const [seededFor, setSeededFor] = useState<GrokManagedAccountSummary | null>(null)
  if (seededFor !== target) {
    setSeededFor(target)
    setValue(target?.displayName ?? '')
  }
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('accounts.rename.title', 'Rename account')}</DialogTitle>
          <DialogDescription>
            {t(
              'accounts.rename.description',
              'Only the name Tavro shows changes. Leave it blank to show {{email}}.',
              { email: target?.email ?? '' }
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Input
            autoFocus
            value={value}
            maxLength={MANAGED_ACCOUNT_DISPLAY_NAME_MAX_LENGTH}
            placeholder={target?.email ?? ''}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                onSave(value.trim() ? value : null)
              }
            }}
          />
        </div>
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            disabled={!target?.displayName}
            onClick={() => onSave(null)}
          >
            {t('accounts.rename.reset', 'Reset to default')}
          </Button>
          <span className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('accounts.rename.cancel', 'Cancel')}
            </Button>
            <Button type="button" onClick={() => onSave(value.trim() ? value : null)}>
              {t('accounts.rename.save', 'Save')}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Confirms removing a managed account before its isolated sign-in folder is deleted. */
export function GrokRemoveDialog({
  target,
  onClose,
  onConfirm
}: {
  target: GrokManagedAccountSummary | null
  onClose: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('grokAccounts.remove.title', 'Remove Grok account?')}</DialogTitle>
          <DialogDescription>
            <span className="block font-medium text-foreground">
              {target ? target.displayName || target.email : ''}
            </span>
            {t(
              'grokAccounts.remove.description',
              "Tavro deletes this account's own Grok sign-in folder. Your other Grok sign-ins and the login in your home folder are not touched."
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('grokAccounts.remove.cancel', 'Cancel')}
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            {t('grokAccounts.remove.confirm', 'Remove')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
