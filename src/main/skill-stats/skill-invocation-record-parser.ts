const SKILL_MD_PATH_RE = /[/\\]skills[/\\]([a-zA-Z0-9._-]+)[/\\]SKILL\.md\b/gi
const MANUAL_COMMAND_RE = /(?:^|[\s(])([/$])([a-zA-Z][a-zA-Z0-9_-]{1,63})(?![/\\a-zA-Z0-9_-])/g

const BUILTIN_CHAT_COMMANDS = new Set([
  'help',
  'clear',
  'compact',
  'model',
  'exit',
  'quit',
  'status',
  'cost',
  'login',
  'logout',
  'init',
  'review',
  'bug',
  'doctor',
  'config',
  'resume',
  'memory',
  'mcp',
  'permissions',
  'plan',
  'vim',
  'fast'
])

export function parseTimestamp(raw: unknown, fallbackMs: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  return fallbackMs
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 6 || value == null) {
    return
  }
  if (typeof value === 'string') {
    if (value.length > 0) {
      out.push(value)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, out, depth + 1)
    }
    return
  }
  if (typeof value === 'object') {
    for (const val of Object.values(value as Record<string, unknown>)) {
      collectStrings(val, out, depth + 1)
    }
  }
}

export function isUserRecord(record: Record<string, unknown>): boolean {
  const type = typeof record.type === 'string' ? record.type.toLowerCase() : ''
  const role = typeof record.role === 'string' ? record.role.toLowerCase() : ''
  if (type === 'user' || type === 'human' || role === 'user' || role === 'human') {
    return true
  }
  const message = record.message as Record<string, unknown> | undefined
  if (message && typeof message.role === 'string' && message.role.toLowerCase() === 'user') {
    return true
  }
  const payload = record.payload as Record<string, unknown> | undefined
  return Boolean(payload && typeof payload.type === 'string' && payload.type === 'user_message')
}

export function extractUserTexts(record: Record<string, unknown>): string[] {
  const texts: string[] = []
  if (typeof record.prompt === 'string') {
    texts.push(record.prompt)
  }
  if (typeof record.text === 'string') {
    texts.push(record.text)
  }
  if (record.content !== undefined) {
    collectStrings(record.content, texts)
  }
  const message = record.message as Record<string, unknown> | undefined
  if (message?.content !== undefined) {
    collectStrings(message.content, texts)
  }
  const payload = record.payload as Record<string, unknown> | undefined
  if (payload?.message !== undefined) {
    collectStrings(payload.message, texts)
  }
  return texts
}

export function extractAutoSkillNamesFromRecord(record: Record<string, unknown>): string[] {
  const strings: string[] = []
  collectStrings(record, strings)
  const found = new Set<string>()
  for (const text of strings) {
    if (!text.includes('SKILL.md')) {
      continue
    }
    SKILL_MD_PATH_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = SKILL_MD_PATH_RE.exec(text)) !== null) {
      const skillName = match[1]?.trim()
      if (skillName) {
        found.add(skillName)
      }
    }
  }
  return [...found]
}

export function extractManualSkillNames(
  text: string,
  knownSkillNames?: ReadonlySet<string>
): string[] {
  const found = new Set<string>()
  MANUAL_COMMAND_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MANUAL_COMMAND_RE.exec(text)) !== null) {
    const prefix = match[1]
    const candidate = match[2]?.trim()
    if (!candidate) {
      continue
    }
    const lower = candidate.toLowerCase()
    if (knownSkillNames && knownSkillNames.size > 0) {
      if (knownSkillNames.has(lower)) {
        found.add(candidate)
      }
      continue
    }
    if (prefix === '$' || !BUILTIN_CHAT_COMMANDS.has(lower)) {
      found.add(candidate)
    }
  }
  return [...found]
}

export function truncateTitle(raw: string): string {
  const singleLine = raw.replace(/\s+/g, ' ').trim()
  if (singleLine.length <= 80) {
    return singleLine
  }
  return `${singleLine.slice(0, 77)}...`
}

export function parseRecordsFromContent(content: string, ext: string): Record<string, unknown>[] {
  if (ext === '.json') {
    try {
      const parsed = JSON.parse(content) as unknown
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        )
      }
      if (typeof parsed === 'object' && parsed !== null) {
        const obj = parsed as Record<string, unknown>
        if (Array.isArray(obj.messages)) {
          return obj.messages.filter(
            (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
          )
        }
        return [obj]
      }
    } catch {
      return []
    }
    return []
  }

  const records: Record<string, unknown>[] = []
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed[0] !== '{') {
      continue
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (typeof parsed === 'object' && parsed !== null) {
        records.push(parsed as Record<string, unknown>)
      }
    } catch {
      // Skip malformed JSONL lines.
    }
  }
  return records
}
