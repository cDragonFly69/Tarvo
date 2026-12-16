export function textFromContent(content: unknown): string | undefined {
  if (typeof content === 'string') {
    return content
  }
  if (!Array.isArray(content)) {
    return undefined
  }
  let text = ''
  for (const part of content) {
    if (typeof part === 'string') {
      text += part
      continue
    }
    if (!part || typeof part !== 'object') {
      continue
    }
    const value = part as Record<string, unknown>
    const type = value.type
    if (
      typeof value.text === 'string' &&
      (type === undefined || type === 'text' || type === 'output_text')
    ) {
      text += value.text
    }
  }
  return text
}

/** Extract final translation text from an OpenAI, Anthropic or Responses JSON payload. */
export function translationJsonText(raw: unknown): string | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined
  }
  const value = raw as Record<string, unknown>
  if ('choices' in value) {
    if (value.choices == null) {
      return ''
    }
    if (Array.isArray(value.choices)) {
      const choice = value.choices[0]
      if (!choice || typeof choice !== 'object') {
        return ''
      }
      const record = choice as Record<string, unknown>
      const body =
        record.message && typeof record.message === 'object'
          ? (record.message as Record<string, unknown>)
          : record.delta && typeof record.delta === 'object'
            ? (record.delta as Record<string, unknown>)
            : record
      const content = textFromContent(body.content)
      if (content !== undefined) {
        return content
      }
      return typeof record.text === 'string' ? record.text : ''
    }
    return undefined
  }
  if (typeof value.output_text === 'string') {
    return value.output_text
  }
  if (Array.isArray(value.output)) {
    let text = ''
    for (const item of value.output) {
      if (!item || typeof item !== 'object') {
        continue
      }
      const entry = item as Record<string, unknown>
      if (entry.type !== 'message') {
        continue
      }
      const content = textFromContent(entry.content)
      if (content !== undefined) {
        text += content
      }
    }
    return text
  }
  if (value.type === 'message' || typeof value.role === 'string') {
    if (typeof value.content === 'string') {
      return value.content
    }
    if (value.content == null) {
      return ''
    }
  }
  if (Array.isArray(value.content)) {
    const content = textFromContent(value.content)
    if (content !== undefined) {
      return content
    }
  }
  return undefined
}
