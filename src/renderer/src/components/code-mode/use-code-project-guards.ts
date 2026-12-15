import { useLayoutEffect } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { registerWindowCloseGuard } from '@/app-shell/shutdown/window-close-request-coordinator'
import { useCodeMode, type CodeProjectSession } from './code-project-session'
import { describeCodeDrafts, showCodeDraftWarning } from './code-draft-feedback'
import type { Documents } from './openidea-documents'

export function useCodeProjectGuards(session: CodeProjectSession, documents: Documents): void {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  useLayoutEffect(() => {
    const current = () => useCodeMode.getState().session?.id === session.id
    const sync = () => {
      const dirty = documents.store.getState().dirty
      if (current()) {
        useCodeMode.setState({ dirtyCount: dirty.size, dirtyFiles: [...dirty] })
      }
    }
    sync()
    const unsubscribe = documents.store.subscribe((state, previous) => {
      if (state.dirty !== previous.dirty) {
        sync()
      }
    })
    const stop = registerWindowCloseGuard(async () => {
      const { dirty } = documents.store.getState()
      if (!dirty.size) {
        return true
      }
      useCodeMode.setState({ visible: true })
      const accepted = await confirm({
        title: t('codeMode.saveBeforeClose', 'Save {{total}} file(s) before closing?', {
          total: dirty.size
        }),
        description: describeCodeDrafts(useCodeMode.getState(), t),
        descriptionClassName: 'whitespace-pre-line break-all max-h-64 overflow-auto',
        confirmLabel: t('codeMode.saveAndClose', 'Save all and close'),
        cancelLabel: t('codeMode.keepEditing', 'Keep editing'),
        initialFocus: 'cancel'
      })
      if (!accepted || !current()) {
        return false
      }
      try {
        await documents.saveAll()
        return current() && documents.store.getState().dirty.size === 0
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error))
        return false
      }
    })
    const beforeUnload = (event: BeforeUnloadEvent): void => {
      if (!documents.store.getState().dirty.size) {
        return
      }
      event.preventDefault()
      event.returnValue = ''
      useCodeMode.setState({ visible: true })
      showCodeDraftWarning(
        useCodeMode.getState(),
        t('codeMode.unsavedClose', 'Save or revert your Code mode edits before closing Tavro.'),
        t
      )
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      stop()
      unsubscribe()
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [session.id, documents, confirm, t])
}
