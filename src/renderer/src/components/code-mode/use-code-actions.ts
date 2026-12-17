import { useEffect, useEffectEvent, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { createNewTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-create'
import { nextEditorFontZoomLevel } from '../../../../shared/editor/editor-font-zoom'
import type { Tab } from '@/vendor/openidea/editor/core/model/tabs'
import { activateCodeWorkspace, useCodeMode, type CodeProjectSession } from './code-project-session'
import type { Documents } from './openidea-documents'
import type { Tool } from './openidea-layout'

function report(error: unknown): void {
  toast.error(error instanceof Error ? error.message : String(error))
}

export function useCodeActions({
  session,
  documents,
  visible,
  active,
  setTool,
  commands
}: {
  session: CodeProjectSession
  documents: Documents
  visible: boolean
  active?: Tab
  commands: () => void
  setTool: Dispatch<SetStateAction<Tool | null>>
}) {
  const confirm = useConfirmationDialog()
  const t = useTranslate()
  const terminal = () => {
    try {
      activateCodeWorkspace(session)
      const live = useAppStore.getState()
      if (
        live.activeWorkspaceExecutionHostId !== session.executionHostId ||
        live.activeWorktreeId !== session.worktreeId
      ) {
        toast.error(
          t('codeMode.projectChanged', 'The project path has changed. Open the project again.')
        )
        return
      }
      useCodeMode.setState({ conversationsOpen: true })
      createNewTerminalTab(session.worktreeId, undefined, {
        startupCwd: session.root,
        onSettled: (started) => {
          if (!started) {
            toast.error(
              t('codeMode.terminalFailure', 'Could not create a terminal for this workspace.')
            )
          }
        }
      })
    } catch (error) {
      report(error)
    }
  }
  const saveAll = () => void documents.saveAll().catch(report)
  const discard = async (tab: Tab) => {
    const accepted = await confirm({
      title: t('codeMode.discardTitle', 'Discard unsaved changes?'),
      description: tab.input.key,
      confirmLabel: t('codeMode.discard', 'Discard changes'),
      cancelLabel: t('codeMode.keepEditing', 'Keep editing'),
      initialFocus: 'cancel'
    })
    return accepted && useCodeMode.getState().session?.id === session.id
  }
  const close = async (tab: Tab) => {
    if (!documents.store.getState().dirty.has(tab.input.key)) {
      documents.close(tab)
      return
    }
    if (await discard(tab)) {
      documents.close(tab, true)
    }
  }
  const revert = async (tab: Tab) => {
    if (await discard(tab)) {
      await documents.reload(tab.input.key)
    }
  }
  const openTool = (tool: Tool) => {
    setTool(tool)
    const input = document.querySelector<HTMLInputElement>(
      `[data-openidea] [data-tool="${tool}"] input`
    )
    input?.select()
  }
  const keydown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented || event.altKey) {
      return
    }
    const target = event.target
    if (
      target instanceof Element &&
      (target.closest('[data-code-conversations]') ||
        (target !== document.body && !target.closest('[data-openidea]')))
    ) {
      return
    }
    const mod = navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey
    const key = event.key.toLowerCase()
    if (event.ctrlKey && event.code === 'Backquote') {
      terminal()
    } else if (event.ctrlKey && key === 'tab') {
      documents.cycle(event.shiftKey ? -1 : 1)
    } else if (!mod) {
      return
    } else if (key === 'p' && event.shiftKey) {
      commands()
    } else if (key === 's') {
      if (event.shiftKey) {
        saveAll()
      } else if (active) {
        void documents
          .save(
            target instanceof Element
              ? (target.closest<HTMLElement>('[data-secondary]')?.dataset.secondary ??
                  active.input.key)
              : active.input.key
          )
          .catch(report)
      }
    } else if (key === 'b' && !event.shiftKey) {
      setTool((old) => (old ? null : 'project'))
    } else if (key === 'p' && !event.shiftKey) {
      openTool('files')
    } else if (key === 'f' && event.shiftKey) {
      openTool('text')
    } else if (key === 'w' && active && !event.shiftKey) {
      void close(active)
    } else if (key === 't' && event.shiftKey) {
      documents.reopen()
    } else if (['=', '+', '-', '0'].includes(key)) {
      const state = useAppStore.getState()
      state.setEditorFontZoomLevel(
        nextEditorFontZoomLevel(
          state.editorFontZoomLevel,
          key === '0' ? 'reset' : key === '-' ? 'out' : 'in'
        )
      )
    } else {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  })
  useEffect(() => {
    if (!visible) {
      return
    }
    const listener = (event: KeyboardEvent) => keydown(event)
    const focus = (event: FocusEvent) => {
      window.api.ui.setCodeWorkbenchActive(
        !(event.target instanceof Element && event.target.closest('[data-code-conversations]'))
      )
    }
    window.api.ui.setCodeWorkbenchActive(true)
    window.addEventListener('focusin', focus)
    window.addEventListener('keydown', listener, true)
    return () => {
      window.api.ui.setCodeWorkbenchActive(false)
      window.removeEventListener('focusin', focus)
      window.removeEventListener('keydown', listener, true)
    }
  }, [visible])
  return {
    terminal,
    saveAll,
    close,
    revert,
    files: () => openTool('files'),
    text: () => openTool('text'),
    project: () => openTool('project')
  }
}
