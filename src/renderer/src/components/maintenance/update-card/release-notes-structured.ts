import type { StartupChangelogBatch } from './startup-changelog-model'

export type ReleaseCategory = 'added' | 'improved' | 'fixed'

export type ReleaseAreaId =
  | 'usage'
  | 'sidebar'
  | 'network'
  | 'proxy'
  | 'chat'
  | 'agents'
  | 'settings'
  | 'terminal'
  | 'updates'
  | 'translation'
  | 'appearance'
  | 'workspace'

export type StructuredReleaseItem = {
  id: string
  category: ReleaseCategory
  areaId: ReleaseAreaId
  lead: string | null
  body: string
}

export type StructuredReleaseAreaGroup = {
  key: string
  areaId: ReleaseAreaId
  items: readonly StructuredReleaseItem[]
}

export type StructuredReleaseNotes = {
  id: string
  version: string
  date: string
  source: 'remote' | 'local'
  title: string
  highlight: { title: string; line: string } | null
  releaseNotesUrl?: string
  added: readonly StructuredReleaseItem[]
  improved: readonly StructuredReleaseItem[]
  fixed: readonly StructuredReleaseItem[]
}

export type InlineReleaseToken =
  | { key: string; kind: 'text'; text: string }
  | { key: string; kind: 'code'; text: string }
  | { key: string; kind: 'strong'; text: string }
  | { key: string; kind: 'link'; text: string; url: string }

const FIX_PATTERN =
  /修复|问题修复|误报|崩溃|卡死|死锁|报错|异常|故障|失灵|回归|乱码|泄漏|\bfix(?:es|ed|ing)?\b|\bbug(?:s)?\b|\bcrash(?:es)?\b|\bregression\b|\bstall(?:ed|s)?\b/i

const IMPROVE_PATTERN =
  /优化|改进|提升|减负|精简|清爽|稳定|升级|重构|对齐|排版|同步|加速|统一|折叠|合并|护航|\bimprov(?:e|ed|es|ement)\b|\bpolish\b|\boptimi[sz]e\b|\bdeclutter\b|\brefactor\b/i

const ADDED_PATTERN =
  /新增|新功能|支持|引入|增加|首次|推出|上线|\badd(?:ed|s)?\b|\bnew\b|\bintroduc(?:e|ed)\b|\bsupport(?:s|ed)?\b/i

const AREA_RULES: readonly { areaId: ReleaseAreaId; pattern: RegExp }[] = [
  { areaId: 'usage', pattern: /用量|额度|token|quota|usage|billing|成本|费用|计费/i },
  {
    areaId: 'proxy',
    pattern: /代理|节点|住宅\s*ip|机房\s*ip|出口\s*ip|proxy|egress|dns|跳变|截断/i
  },
  { areaId: 'network', pattern: /网络|联网|体检|遥测|telemetry|network/i },
  { areaId: 'translation', pattern: /翻译|译文|translat/i },
  { areaId: 'updates', pattern: /更新|重启|升级|版本|changelog|release|update/i },
  { areaId: 'sidebar', pattern: /侧栏|侧边栏|底栏|导航|菜单|徽章|头像|sidebar|rail|footer/i },
  { areaId: 'terminal', pattern: /终端|命令行|pty|shell|cli|terminal/i },
  { areaId: 'settings', pattern: /设置|配置|偏好|settings|config/i },
  {
    areaId: 'agents',
    pattern: /claude|codex|deepseek|gemini|antigravity|tbot|bot|智能体|模型|账号|agent/i
  },
  { areaId: 'chat', pattern: /聊天|对话|消息|输入|回复|思考|折叠|chat|composer|session|会话/i },
  { areaId: 'appearance', pattern: /主题|外观|图标|配色|动画|视觉|icon|theme|ui/i },
  { areaId: 'workspace', pattern: /工作区|worktree|文件|项目|workspace|git/i }
]

const INLINE_TOKEN_RE =
  /`([^`\n]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'）])/g

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function tokenizeInlineReleaseText(text: string): readonly InlineReleaseToken[] {
  if (!text) {
    return []
  }
  const tokens: InlineReleaseToken[] = []
  let cursor = 0
  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const index = match.index ?? 0
    if (index > cursor) {
      tokens.push({ key: `t:${cursor}`, kind: 'text', text: text.slice(cursor, index) })
    }
    if (match[1] !== undefined) {
      tokens.push({ key: `c:${index}`, kind: 'code', text: match[1] })
    } else if (match[2] !== undefined && match[3] !== undefined) {
      if (isSafeHttpUrl(match[3])) {
        tokens.push({ key: `l:${index}`, kind: 'link', text: match[2], url: match[3] })
      } else {
        tokens.push({ key: `t:${index}`, kind: 'text', text: match[2] })
      }
    } else if (match[4] !== undefined) {
      tokens.push({ key: `s:${index}`, kind: 'strong', text: match[4] })
    } else if (match[5] !== undefined) {
      if (isSafeHttpUrl(match[5])) {
        tokens.push({ key: `l:${index}`, kind: 'link', text: match[5], url: match[5] })
      } else {
        tokens.push({ key: `t:${index}`, kind: 'text', text: match[5] })
      }
    }
    cursor = index + match[0].length
  }
  if (cursor < text.length) {
    tokens.push({ key: `t:${cursor}`, kind: 'text', text: text.slice(cursor) })
  }
  return tokens
}

export function inferReleaseArea(
  lead: string | null,
  body: string,
  groupTitle: string
): ReleaseAreaId {
  const leadAndBody = `${lead ?? ''} ${body}`
  for (const rule of AREA_RULES) {
    if (rule.pattern.test(leadAndBody)) {
      return rule.areaId
    }
  }
  for (const rule of AREA_RULES) {
    if (rule.pattern.test(groupTitle)) {
      return rule.areaId
    }
  }
  return 'workspace'
}

export function classifyReleaseCategory(
  groupKind: 'features' | 'fixes' | 'release',
  lead: string | null,
  body: string
): ReleaseCategory {
  if (groupKind === 'fixes') {
    return 'fixed'
  }
  const combined = `${lead ?? ''} ${body}`.trim()
  const leadText = (lead ?? '').trim()
  if (FIX_PATTERN.test(leadText) && !ADDED_PATTERN.test(leadText)) {
    return 'fixed'
  }
  if (!leadText && FIX_PATTERN.test(combined) && !ADDED_PATTERN.test(combined)) {
    return 'fixed'
  }
  if (IMPROVE_PATTERN.test(leadText) && !ADDED_PATTERN.test(leadText)) {
    return 'improved'
  }
  if (ADDED_PATTERN.test(combined)) {
    return 'added'
  }
  if (FIX_PATTERN.test(combined)) {
    return 'fixed'
  }
  if (IMPROVE_PATTERN.test(combined)) {
    return 'improved'
  }
  return groupKind === 'features' ? 'added' : 'improved'
}

export function groupReleaseItemsByArea(
  items: readonly StructuredReleaseItem[]
): readonly StructuredReleaseAreaGroup[] {
  const groups: { key: string; areaId: ReleaseAreaId; items: StructuredReleaseItem[] }[] = []
  const byArea = new Map<
    ReleaseAreaId,
    { key: string; areaId: ReleaseAreaId; items: StructuredReleaseItem[] }
  >()
  for (const item of items) {
    const existing = byArea.get(item.areaId)
    if (existing) {
      existing.items.push(item)
    } else {
      const next = { key: `area:${item.areaId}`, areaId: item.areaId, items: [item] }
      byArea.set(item.areaId, next)
      groups.push(next)
    }
  }
  return groups
}

export function buildStructuredReleaseNotes(batch: StartupChangelogBatch): StructuredReleaseNotes {
  const added: StructuredReleaseItem[] = []
  const improved: StructuredReleaseItem[] = []
  const fixed: StructuredReleaseItem[] = []

  let seq = 0
  for (const group of batch.groups) {
    for (const entry of group.entries) {
      const lead = entry.lead?.trim() || null
      const body = entry.text.trim()
      if (!lead && !body) {
        continue
      }
      const category = classifyReleaseCategory(group.kind, lead, body)
      const areaId = inferReleaseArea(lead, body, group.title)
      const item: StructuredReleaseItem = {
        id: `${batch.id}:${category}:${seq++}`,
        category,
        areaId,
        lead,
        body
      }
      if (category === 'added') {
        added.push(item)
      } else if (category === 'improved') {
        improved.push(item)
      } else {
        fixed.push(item)
      }
    }
  }

  const trimmedSummary = batch.summary.trim()
  const highlight =
    trimmedSummary.length > 0
      ? {
          title: batch.groups[0]?.title?.trim() || batch.title.trim() || `Tavro v${batch.version}`,
          line: trimmedSummary
        }
      : null

  return {
    id: batch.id,
    version: batch.version,
    date: batch.date,
    source: batch.source,
    title: batch.title,
    highlight,
    releaseNotesUrl: batch.releaseNotesUrl,
    added,
    improved,
    fixed
  }
}
