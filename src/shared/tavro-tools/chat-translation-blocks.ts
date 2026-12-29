export type TranslationSegment =
  | { kind: 'preserved'; text: string }
  | {
      kind: 'prose'
      text: string
      leadingWhitespace: string
      core: string
      trailingWhitespace: string
    }

function toProseSegment(text: string): TranslationSegment {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
  return {
    kind: 'prose',
    text,
    leadingWhitespace: match?.[1] ?? '',
    core: match?.[2] ?? text,
    trailingWhitespace: match?.[3] ?? ''
  }
}

function stripLineEnding(line: string): string {
  return line.replace(/\r?\n$/, '')
}

function extractTrailingNewline(text: string): { body: string; newline: string } {
  const match = /(\r?\n)$/.exec(text)
  if (!match) {
    return { body: text, newline: '' }
  }
  return { body: text.slice(0, -match[1]!.length), newline: match[1]! }
}

const ATTACHMENT_MARKER_SOURCE =
  '(?:<attached-(?:image|file)\\b[^>]*\\/\\s*>|\\[(?:image|file|attachment)\\s*#\\d+\\](?!\\())'
const STANDALONE_ATTACHMENT_PATTERN = new RegExp(ATTACHMENT_MARKER_SOURCE, 'giu')
const LEADING_ATTACHMENT_PATTERN = new RegExp(
  `^(\\s*(?:${ATTACHMENT_MARKER_SOURCE}(?:[ \\t]+(?=${ATTACHMENT_MARKER_SOURCE}))?)+)`,
  'iu'
)
const TRAILING_ATTACHMENT_PATTERN = new RegExp(
  `((?:${ATTACHMENT_MARKER_SOURCE}(?:[ \\t]+(?=${ATTACHMENT_MARKER_SOURCE}))?)+\\s*)$`,
  'iu'
)

function isStandaloneAttachmentLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) {
    return false
  }
  return trimmed.replace(STANDALONE_ATTACHMENT_PATTERN, '').trim().length === 0
}

function splitProseAttachmentBoundaries(prose: string): TranslationSegment[] {
  const result: TranslationSegment[] = []
  let remaining = prose

  const leadingMatch = LEADING_ATTACHMENT_PATTERN.exec(remaining)
  if (leadingMatch && leadingMatch[1]!.length < remaining.length) {
    result.push({ kind: 'preserved', text: leadingMatch[1]! })
    remaining = remaining.slice(leadingMatch[1]!.length)
  }

  const trailingMatch = TRAILING_ATTACHMENT_PATTERN.exec(remaining)
  let trailingPreserved: string | undefined
  if (trailingMatch && trailingMatch[1]!.length < remaining.length) {
    trailingPreserved = trailingMatch[1]!
    remaining = remaining.slice(0, -trailingPreserved.length)
  }

  if (remaining.length > 0) {
    result.push(toProseSegment(remaining))
  }
  if (trailingPreserved) {
    result.push({ kind: 'preserved', text: trailingPreserved })
  }
  return result
}

/**
 * Split text into preserved blocks (fenced code blocks, pasted-text blocks, standalone attachment lines)
 * that are never sent to the translation model, and prose blocks that are translated.
 */
export function splitTranslationBlocks(text: string): TranslationSegment[] {
  const segments: TranslationSegment[] = []
  const lines = text.split(/(?<=\n)/)
  let proseBuffer: string[] = []
  let index = 0

  const flushProse = () => {
    if (proseBuffer.length === 0) {
      return
    }
    const prose = proseBuffer.join('')
    proseBuffer = []
    if (prose.length > 0) {
      segments.push(...splitProseAttachmentBoundaries(prose))
    }
  }

  while (index < lines.length) {
    const line = lines[index]!
    const lineWithoutNewline = stripLineEnding(line)
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(lineWithoutNewline)
    if (fenceMatch) {
      const fence = fenceMatch[1]!
      const fenceChar = fence[0]!
      const info = fenceMatch[2] ?? ''
      const isSingleLineBacktickFence = fenceChar === '`' && info.includes('`')
      if (!isSingleLineBacktickFence) {
        flushProse()
        const blockLines = [line]
        index++
        while (index < lines.length) {
          const nextLine = lines[index]!
          const nextWithoutNewline = stripLineEnding(nextLine)
          blockLines.push(nextLine)
          index++
          const closeMatch = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(nextWithoutNewline)
          if (
            closeMatch &&
            closeMatch[1]![0] === fenceChar &&
            closeMatch[1]!.length >= fence.length
          ) {
            break
          }
        }
        // Keep trailing newline outside the preserved block so prose whitespace stays balanced.
        const { body, newline } = extractTrailingNewline(blockLines.join(''))
        segments.push({ kind: 'preserved', text: body })
        if (newline) {
          proseBuffer.push(newline)
        }
        continue
      }
    }

    if (/^[ \t]*<pasted-text\b[^>]*>/u.test(lineWithoutNewline)) {
      const blockLines = [line]
      let closed = /<\/pasted-text>[ \t]*$/u.test(lineWithoutNewline)
      let scan = index + 1
      while (!closed && scan < lines.length) {
        const nextLine = lines[scan]!
        const nextWithoutNewline = stripLineEnding(nextLine)
        blockLines.push(nextLine)
        scan++
        if (/<\/pasted-text>[ \t]*$/u.test(nextWithoutNewline)) {
          closed = true
        }
      }
      if (closed) {
        flushProse()
        index = scan
        const { body, newline } = extractTrailingNewline(blockLines.join(''))
        segments.push({ kind: 'preserved', text: body })
        if (newline) {
          proseBuffer.push(newline)
        }
        continue
      }
    }

    if (isStandaloneAttachmentLine(lineWithoutNewline)) {
      flushProse()
      const { body, newline } = extractTrailingNewline(line)
      segments.push({ kind: 'preserved', text: body })
      if (newline) {
        proseBuffer.push(newline)
      }
      index++
      continue
    }

    proseBuffer.push(line)
    index++
  }

  flushProse()
  return segments
}
