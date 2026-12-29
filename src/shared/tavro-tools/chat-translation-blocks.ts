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

function isStandaloneAttachmentLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) {
    return false
  }
  return trimmed.replace(/<attached-(?:image|file)\b[^>]*\/\s*>/gu, '').trim().length === 0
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
      segments.push(toProseSegment(prose))
    }
  }

  while (index < lines.length) {
    const line = lines[index]!
    const lineWithoutNewline = line.endsWith('\n') ? line.slice(0, -1) : line
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(lineWithoutNewline)
    if (fenceMatch) {
      const fence = fenceMatch[1]!
      const fenceChar = fence[0]!
      const info = fenceMatch[2] ?? ''
      const isSingleLineBacktickFence =
        fenceChar === '`' && info.includes(fence) && info.trimEnd().endsWith(fence)
      if (!isSingleLineBacktickFence) {
        flushProse()
        const blockLines = [line]
        index++
        while (index < lines.length) {
          const nextLine = lines[index]!
          const nextWithoutNewline = nextLine.endsWith('\n') ? nextLine.slice(0, -1) : nextLine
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
        let blockText = blockLines.join('')
        if (blockText.endsWith('\n')) {
          blockText = blockText.slice(0, -1)
          proseBuffer.push('\n')
        }
        segments.push({ kind: 'preserved', text: blockText })
        continue
      }
    }

    if (/^[ \t]*<pasted-text\b[^>]*>/u.test(lineWithoutNewline)) {
      const blockLines = [line]
      let closed = /<\/pasted-text>[ \t]*$/u.test(lineWithoutNewline)
      let scan = index + 1
      while (!closed && scan < lines.length) {
        const nextLine = lines[scan]!
        const nextWithoutNewline = nextLine.endsWith('\n') ? nextLine.slice(0, -1) : nextLine
        blockLines.push(nextLine)
        scan++
        if (/<\/pasted-text>[ \t]*$/u.test(nextWithoutNewline)) {
          closed = true
        }
      }
      if (closed) {
        flushProse()
        index = scan
        let blockText = blockLines.join('')
        if (blockText.endsWith('\n')) {
          blockText = blockText.slice(0, -1)
          proseBuffer.push('\n')
        }
        segments.push({ kind: 'preserved', text: blockText })
        continue
      }
    }

    if (isStandaloneAttachmentLine(lineWithoutNewline)) {
      flushProse()
      segments.push({ kind: 'preserved', text: lineWithoutNewline })
      if (line.endsWith('\n')) {
        proseBuffer.push('\n')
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
