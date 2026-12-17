import { useEffect, useRef, useState } from 'react'
import { MergeView } from '@codemirror/merge'
import { EditorState } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { Button } from '@/components/ui/button'
import { getRuntimeGitDiff } from '@/runtime/source-control/git/runtime-git-diff-client'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import type { GitStatusEntry } from '../../../../shared/git/status/git-status-types'
import type { CodeProjectSession } from './code-project-session'
import { useTranslate } from '@/i18n/use-translate'
export function GitChanges({
  session,
  revision
}: {
  session: CodeProjectSession
  revision: number
}) {
  const t = useTranslate()
  const [entries, setEntries] = useState<GitStatusEntry[]>([])
  const [selected, setSelected] = useState<GitStatusEntry>()
  const [error, setError] = useState('')
  const parent = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    const context = {
      ...session.context,
      worktreePath: session.root,
      worktreeId: session.worktreeId
    }
    let view: MergeView | undefined
    const load = async () => {
      const status = await getRuntimeGitStatus(context, {
        signal: controller.signal,
        includeLineStats: false
      })
      if (controller.signal.aborted) {
        return
      }
      setEntries(status.entries)
      const file =
        status.entries.find((e) => e.path === selected?.path && e.area === selected.area) ??
        status.entries[0]
      if (!file) {
        return
      }
      const diff = await getRuntimeGitDiff(context, {
        filePath: file.path,
        staged: file.area === 'staged',
        oldPath: file.oldPath
      })
      if (controller.signal.aborted || !parent.current) {
        return
      }
      if (diff.kind === 'binary' || diff.largeDiffRenderLimit) {
        throw new Error(t('codeMode.diffLimit', 'Binary or large diff'))
      }
      const extensions = [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        lineNumbers()
      ]
      view = new MergeView({
        parent: parent.current,
        a: { doc: diff.originalContent, extensions },
        b: { doc: diff.modifiedContent, extensions },
        collapseUnchanged: { margin: 3 }
      })
    }
    setError('')
    void load().catch((err: unknown) => {
      if (!controller.signal.aborted) {
        setError(String(err))
      }
    })
    return () => {
      controller.abort()
      view?.destroy()
    }
  }, [session, revision, selected, t])
  return (
    <div className="flex min-h-0 flex-1 text-xs">
      <div className="w-48 shrink-0 scrollbar-sleek overflow-auto border-r p-1">
        {entries.map((e) => (
          <Button
            key={e.area + e.path}
            size="xs"
            variant="ghost"
            className="w-full justify-start"
            title={e.path}
            onClick={() => setSelected(e)}
          >
            <span className="truncate">
              {e.area} · {e.path}
            </span>
          </Button>
        ))}
      </div>
      <div className="flex-1 scrollbar-sleek overflow-auto p-2">
        {error || (!entries.length ? t('codeMode.noResults', 'No results') : null)}
        <div ref={parent} />
      </div>
    </div>
  )
}
