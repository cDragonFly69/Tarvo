import type { TabsState } from '@/vendor/openidea/editor/core/model/tabs'
import { EditorState, type Text } from '@codemirror/state'
import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { baseExtensions, detectIndent, language } from '@/vendor/openidea/editor/core/cm/setup'
import { translate } from '@/i18n/i18n'
import type { WorkbenchOperations } from '../../../../shared/code-workbench/workbench-protocol'

export type FileAccess = {
  read: (path: string, signal: AbortSignal) => Promise<WorkbenchOperations['readFile']['result']>
  write: (
    args: WorkbenchOperations['writeFile']['args'],
    signal: AbortSignal
  ) => Promise<WorkbenchOperations['writeFile']['result']>
}

export type Document = {
  path: string
  state: EditorState
  baseline: Text
  signature: string
  top: number
  left: number
  languageName?: string
  saving?: Promise<void>
}

export type Location = { line: number; column: number; matchLength: number }

export async function createDocument(
  { content, signature }: WorkbenchOperations['readFile']['result'],
  path: string,
  signal: AbortSignal
): Promise<Document> {
  const detected = detectIndent(content)
  const lineBreak = /\r\n?|\n/.exec(content)?.[0] ?? '\n'
  if (
    lineBreak === '\n'
      ? content.includes('\r')
      : lineBreak === '\r'
        ? content.includes('\n')
        : /\r(?!\n)|(?:^|[^\r])\n/.test(content)
  ) {
    throw new Error(
      translate('codeMode.mixedLines', 'Mixed line endings. Open in Tavro to preserve them.')
    )
  }
  const languageInfo = LanguageDescription.matchFilename(languages, path.split('/').at(-1)!)
  const support = await languageInfo?.load()
  signal.throwIfAborted()
  const state = EditorState.create({
    doc: content,
    extensions: [
      EditorState.lineSeparator.of(lineBreak),
      baseExtensions(path, {
        tabSize: detected?.size ?? 4,
        insertSpaces: detected?.insertSpaces ?? true
      })
    ]
  })
  return {
    path,
    state: support ? state.update({ effects: language.reconfigure(support) }).state : state,
    baseline: state.doc,
    signature,
    top: 0,
    left: 0,
    languageName: languageInfo?.name
  }
}

export type Snapshot = {
  canGoBack: boolean
  canGoForward: boolean
  tabs: TabsState
  dirty: ReadonlySet<string>
  pending: ReadonlySet<string>
  errors: ReadonlyMap<string, string>
  loading: boolean
  current: Document | undefined
  location: Location | undefined
}
export function fileFor(tabs: TabsState) {
  const pane = tabs.panes[tabs.activePane]
  return pane.tabs.find((tab) => tab.id === pane.active)
}
