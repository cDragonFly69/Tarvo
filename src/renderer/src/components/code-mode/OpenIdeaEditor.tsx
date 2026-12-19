import { useLayoutEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { EditorView } from '@codemirror/view'
import { Facet, StateEffect } from '@codemirror/state'
import { syntaxHighlighting } from '@codemirror/language'
import { openideaHighlightStyle } from '@/vendor/openidea/editor/core/cm/highlight'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { computeEditorFontSize } from '../../../../shared/editor/editor-font-zoom'
import type { Documents, EditorDocument } from './openidea-documents'

const theme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--foreground)',
    background: 'var(--editor-surface)',
    fontSize: 'inherit'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: '"JetBrains Mono", "SFMono-Regular", Menlo, Consolas, var(--font-mono)',
    lineHeight: '1.58',
    scrollbarColor: 'var(--muted-foreground) var(--editor-surface)'
  },
  '.cm-line.cm-openidea-guides': {
    backgroundImage: 'var(--openidea-guide-images)',
    backgroundPosition: 'var(--openidea-guide-positions)',
    backgroundSize: '1px 100%',
    backgroundRepeat: 'no-repeat'
  },
  '.cm-content': { caretColor: 'var(--foreground)', paddingBlock: '10px' },
  '.cm-line': { paddingInline: '12px' },
  '.cm-gutters': {
    background: 'var(--editor-surface)',
    color: 'var(--muted-foreground)',
    borderRight: '1px solid var(--border)'
  },
  '.cm-lineNumbers .cm-gutterElement': { paddingLeft: '14px', minWidth: '3em' },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--foreground) 7%, transparent)'
  },
  '.cm-activeLineGutter': { color: 'var(--foreground)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--foreground)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    background: 'color-mix(in srgb,var(--ring) 28%,transparent)'
  },
  '.cm-selectionMatch,.cm-searchMatch,.cm-matchingBracket': {
    background: 'color-mix(in srgb,var(--ring) 18%,transparent)',
    outline: '1px solid var(--ring)'
  },
  '.cm-nonmatchingBracket': { outline: '1px solid var(--destructive)' },
  '.cm-panels, .cm-tooltip': {
    background: 'var(--popover)',
    color: 'var(--popover-foreground)',
    borderColor: 'var(--border)'
  },
  '.cm-panel.cm-search': { padding: '6px', fontFamily: 'var(--font-sans)' },
  '.cm-panel.cm-search input,.cm-panel.cm-search button': {
    background: 'var(--secondary)',
    color: 'var(--secondary-foreground)',
    borderColor: 'var(--border)',
    borderRadius: 'var(--radius)'
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    background: 'var(--accent)',
    color: 'var(--accent-foreground)'
  }
})

const installed = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) })

function position(view: EditorView): string {
  const head = view.state.selection.main.head
  const line = view.state.doc.lineAt(head)
  return `${line.number} : ${head - line.from + 1}`
}

export function OpenIdeaEditor({
  documents,
  model,
  visible,
  secondary = false
}: {
  documents: Documents
  model: EditorDocument
  visible: boolean
  secondary?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const parent = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const [cursor, setCursor] = useState('')
  const zoom = useAppStore((state) => state.editorFontZoomLevel)
  const location = useStore(documents.store, (state) => state.location)
  useLayoutEffect(() => {
    if (!parent.current || !visible) {
      return
    }
    const view = new EditorView({
      parent: parent.current,
      state: model.state,
      dispatchTransactions(transactions, view) {
        view.update(transactions)
        documents.edit(model, view.state)
        if (transactions.some((tr) => tr.selection || tr.docChanged)) {
          setCursor(position(view))
        }
      }
    })
    if (!view.state.facet(installed)) {
      view.dispatch({
        effects: StateEffect.appendConfig.of([
          theme,
          syntaxHighlighting(openideaHighlightStyle),
          installed.of(true)
        ])
      })
    }
    editor.current = view
    view.scrollDOM.classList.add('scrollbar-editor')
    view.scrollDOM.scrollTop = model.top
    view.scrollDOM.scrollLeft = model.left
    setCursor(position(view))
    if (!secondary && !document.activeElement?.matches('input, textarea, [contenteditable=true]')) {
      view.focus()
    }
    return () => {
      model.top = view.scrollDOM.scrollTop
      model.left = view.scrollDOM.scrollLeft
      view.destroy()
      editor.current = null
    }
  }, [model, documents, visible, secondary])
  useLayoutEffect(() => {
    const view = editor.current
    if (secondary || !location || !view) {
      return
    }
    const doc = view.state.doc
    const line = doc.line(Math.max(1, Math.min(doc.lines, location.line)))
    const anchor = Math.max(line.from, Math.min(line.to, line.from + location.column - 1))
    view.dispatch({
      selection: { anchor, head: Math.min(line.to, anchor + location.matchLength) },
      effects: EditorView.scrollIntoView(anchor, { y: 'center' })
    })
    view.focus()
    documents.store.setState({ location: undefined })
  }, [documents, location, visible, model, secondary])
  return (
    <>
      <div
        ref={parent}
        className="min-h-0 flex-1 overflow-hidden"
        style={{ fontSize: computeEditorFontSize(14, zoom) }}
      />
      <div
        data-tcode-statusbar=""
        className="flex h-9 shrink-0 items-center justify-end gap-4 border-t border-border px-3 text-xs text-muted-foreground"
      >
        <span className="font-mono tabular-nums">{cursor}</span>
        <span>
          {model.state.lineBreak === '\r\n'
            ? t('codeMode.lineEndingCrlf', 'CRLF')
            : model.state.lineBreak === '\r'
              ? t('codeMode.lineEndingCr', 'CR')
              : t('codeMode.lineEndingLf', 'LF')}
        </span>
        <span>{t('codeMode.encodingUtf8', 'UTF-8')}</span>
        <span>{model.languageName ?? t('codeMode.plainText', 'Plain Text')}</span>
      </div>
    </>
  )
}
