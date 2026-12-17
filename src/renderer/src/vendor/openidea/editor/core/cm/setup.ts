import { indentGuides } from './indentGuides'
// OpenIDEA (Apache-2.0), modified for Tavro. See vendor/openidea/NOTICE.
import { Compartment, EditorState, type Extension, type Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  dropCursor,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  drawSelection
} from '@codemirror/view'
import {
  bracketMatching,
  indentOnInput,
  indentUnit,
  foldGutter,
  foldKeymap,
  type MatchResult
} from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap
} from '@codemirror/autocomplete'
import { search, searchKeymap } from '@codemirror/search'
import { caretRowHighlight } from './caretRow'
import { selectionMatches } from './selectionMatches'
import { gutterLineDrag } from './gutterDrag'
import { horizontalScrollHold } from './horizontalScrollHold'

export const language = new Compartment()

export interface EffectiveIndent {
  tabSize: number
  insertSpaces: boolean
  /** Indent width when it differs from the tab size (Code Style › Indent). */
  indentSize?: number
}

/** Indentation found in a file's text (Detect and use existing file indents for editing). */
export function detectIndent(text: string): { insertSpaces: boolean; size?: number } | null {
  let tabs = 0
  let spaces = 0
  const deltas = new Map<number, number>()
  let prev = 0
  let n = 0
  for (const line of text.split('\n', 4000)) {
    if (!line.trim()) continue
    n++
    const m = /^[ \t]*/.exec(line)![0]
    if (m.startsWith('\t')) tabs++
    else if (m.length >= 2) spaces++
    if (!m.includes('\t')) {
      const d = m.length - prev
      if (d >= 2 && d <= 8) deltas.set(d, (deltas.get(d) ?? 0) + 1)
      prev = m.length
    }
  }
  if (n < 2 || (tabs === 0 && spaces === 0)) return null
  if (tabs > spaces) return { insertSpaces: false }
  let best: number | undefined
  for (const [d, c] of deltas)
    if (best === undefined || c > deltas.get(best)! || (c === deltas.get(best)! && d < best))
      best = d
  return { insertSpaces: true, size: best }
}

function indentExtension(indent: EffectiveIndent): Extension {
  return [
    EditorState.tabSize.of(indent.tabSize),
    indentUnit.of(
      indent.insertSpaces ? ' '.repeat(Math.max(1, indent.indentSize ?? indent.tabSize)) : '\t'
    )
  ]
}

const matchingBracket = Decoration.mark({ class: 'cm-matchingBracket' })
const matchingTag = Decoration.mark({ class: 'cm-matchingBracket cm-matchingTag' })
const nonmatchingBracket = Decoration.mark({ class: 'cm-nonmatchingBracket' })

/** Like the default, but matched tag names (HTML / XML / JSX) get their own mark, as IDEA's MATCHED_TAG_NAME. */
function renderMatch(match: MatchResult, state: EditorState): readonly Range<Decoration>[] {
  const mark = (from: number, to: number) =>
    !match.matched
      ? nonmatchingBracket
      : /^[()[\]{}]$/.test(state.sliceDoc(from, to))
        ? matchingBracket
        : matchingTag
  const out = [mark(match.start.from, match.start.to).range(match.start.from, match.start.to)]
  if (match.end) out.push(mark(match.end.from, match.end.to).range(match.end.from, match.end.to))
  return out
}

/** Matching-bracket highlight alone, for panes that lack the editor's scope preview (VCS viewers). */
export const braceMatching: Extension = bracketMatching({ renderMatch })

export function baseExtensions(label: string, indent: EffectiveIndent): Extension {
  return [
    lineNumbers(),
    foldGutter(),
    indentGuides,
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    horizontalScrollHold,
    gutterLineDrag,
    indentOnInput(),
    braceMatching,
    closeBrackets(),
    autocompletion(),
    caretRowHighlight,
    selectionMatches(),
    search({ top: true }),
    EditorView.contentAttributes.of({
      spellcheck: 'false',
      autocorrect: 'off',
      autocapitalize: 'off',
      'aria-label': label
    }),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab
    ]),
    language.of([]),
    indentExtension(indent)
  ]
}
