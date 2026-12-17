import { CODE_WORKBENCH_MAX_TEXT_LENGTH } from '../../../../shared/code-workbench/workbench-protocol'
import { escapeRegex } from '../../../../shared/text/regex-escaping'
import { createDocument, type FileAccess, type Document } from './openidea-document-state'
export async function replaceDrafts(
  files: FileAccess,
  signal: AbortSignal,
  paths: string[],
  query: string,
  replacement: string,
  check: (path: string) => boolean,
  apply: (path: string, model: Document) => void
) {
  const changes = new Map<string, Document>()
  let size = 0
  if (!query || paths.length > 64) {
    throw new Error('Invalid replacement scope')
  }
  for (const path of paths) {
    const disk = await files.read(path, signal)
    size += disk.content.length
    if (size > CODE_WORKBENCH_MAX_TEXT_LENGTH) {
      throw new Error('Replacement too large')
    }
    const model = await createDocument(disk, path, signal)
    const edits: { from: number; to: number; insert: string }[] = []
    for (const match of model.state.doc.toString().matchAll(new RegExp(escapeRegex(query), 'gi'))) {
      size += Math.max(0, replacement.length - match[0].length)
      if (size > CODE_WORKBENCH_MAX_TEXT_LENGTH) {
        throw new Error('Replacement too large')
      }
      edits.push({ from: match.index, to: match.index + match[0].length, insert: replacement })
      if (edits.length > 10000) {
        throw new Error('Too many replacements')
      }
    }
    if (edits.length) {
      model.state = model.state.update({ changes: edits }).state
      changes.set(path, model)
    }
  }
  signal.throwIfAborted()

  if (paths.some(check)) {
    throw new Error('Unsaved files')
  }
  for (const [path, model] of changes) {
    apply(path, model)
  }
}
