import type { NativeChatMessage } from '../native-chat-types'

type SourceOperation =
  | { kind: 'empty' }
  | { kind: 'reset' }
  | { kind: 'append'; message: NativeChatMessage }
  | { kind: 'replace'; index: number; message: NativeChatMessage }

export type NativeToolFoldSourceVersion = {
  previous: NativeToolFoldSourceVersion | null
  operation: SourceOperation
  length: number
  materialized?: readonly NativeChatMessage[]
}

export function createSourceVersion(): NativeToolFoldSourceVersion {
  return { previous: null, operation: { kind: 'empty' }, length: 0 }
}

export function appendSourceVersion(
  previous: NativeToolFoldSourceVersion,
  message: NativeChatMessage
): NativeToolFoldSourceVersion {
  return {
    previous,
    operation: { kind: 'append', message },
    length: previous.length + 1
  }
}

export function replaceSourceVersion(
  previous: NativeToolFoldSourceVersion,
  index: number,
  message: NativeChatMessage
): NativeToolFoldSourceVersion {
  return {
    previous,
    operation: { kind: 'replace', index, message },
    length: previous.length
  }
}

export function resetSourceVersion(): NativeToolFoldSourceVersion {
  return { previous: null, operation: { kind: 'reset' }, length: 0 }
}

/** Materializes one immutable snapshot per version; older handles keep their own arrays. */
export function materializeSourceVersion(
  version: NativeToolFoldSourceVersion
): readonly NativeChatMessage[] {
  if (version.materialized) {
    return version.materialized
  }
  const operations: NativeToolFoldSourceVersion[] = []
  let current: NativeToolFoldSourceVersion | null = version
  while (current) {
    operations.push(current)
    current = current.previous
  }
  const sources: NativeChatMessage[] = []
  for (let index = operations.length - 1; index >= 0; index -= 1) {
    const operation = operations[index]!.operation
    if (operation.kind === 'reset') {
      sources.length = 0
    } else if (operation.kind === 'append') {
      sources.push(operation.message)
    } else if (operation.kind === 'replace') {
      sources[operation.index] = operation.message
    }
  }
  version.materialized = sources
  return sources
}
