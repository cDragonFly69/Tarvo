import { createHash } from 'node:crypto'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { nativeChatFullCommand } from '../../shared/native-chat/tools/native-chat-tool-input-text'
import { redactString } from '../../shared/observability/redactor'
import {
  PROJECT_CONTEXT_MAX_SUMMARY,
  PROJECT_CONTEXT_EVIDENCE,
  type ProjectContextKind,
  type ProjectContextSource
} from '../../shared/project-context/project-context-contract'
import type { ProjectContextCandidate } from './project-context-store'
import { isProjectPreference } from './project-context-retrieval'

export type ProjectContextOrigin = Omit<
  ProjectContextSource,
  'actor' | 'observedAt' | 'itemId' | 'itemRevision' | 'digest' | 'paths'
>
const MAX_MESSAGE_CHARS = 32_000
const MAX_MESSAGE_ITEMS = 8

function summary(text: string): string {
  const clean = redactString(text).trim()
  return clean.length > PROJECT_CONTEXT_MAX_SUMMARY
    ? `${clean.slice(0, PROJECT_CONTEXT_MAX_SUMMARY - 1)}…`
    : clean
}

function category(text: string): ProjectContextKind | null {
  if (/猜测|推测|怀疑|可能|也许|\b(maybe|suspect|hypothesis|likely)\b/i.test(text)) {
    return 'hypothesis'
  }
  if (/分工|负责|交给|\b(assign|delegate|assignment|responsible)\b/i.test(text)) {
    return 'assignment'
  }
  if (/不要|不能|禁止|不得|仅限|只允许|不允许|\b(never|must not|constraint)\b/i.test(text)) {
    return 'constraint'
  }
  if (
    isProjectPreference(text) ||
    /必须|需要|要求|支持|架构决策|约定|\b(must|requirement|required|should|decision)\b/i.test(text)
  ) {
    return 'requirement'
  }
  if (/测试|验收|\b(tests?|passed|verified)\b/i.test(text)) {
    return 'test'
  }
  if (/修改|变更|修复|\b(implemented|changed|fixed)\b/i.test(text)) {
    return 'change'
  }
  return null
}

function messageStatements(text: string): string[] {
  // Quoted documents, code and attachments are evidence, never personal confirmation.
  return text
    .slice(0, MAX_MESSAGE_CHARS)
    .replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/<([a-zA-Z_][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .split(/\n|(?<=[。！？.!?])\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 3 && !/^[>“「"']/.test(line))
    .map((line) => line.replace(/^(?:[-*+]\s+|\d+[.)：]\s*)/, ''))
}

export function captureProjectContextItem(
  item: AgentJournalRenderItem,
  origin: ProjectContextOrigin,
  personal: boolean
): ProjectContextCandidate[] {
  if (item.recovered) {
    return []
  }
  const { body } = item
  const make = (
    identity: string,
    kind: ProjectContextKind,
    text: string,
    status: ProjectContextCandidate['status'],
    evidence: string,
    actor: ProjectContextSource['actor'],
    extra: Pick<ProjectContextSource, 'digest' | 'paths'> = {}
  ): ProjectContextCandidate => ({
    id: createHash('sha256')
      .update(JSON.stringify([origin.sessionId, item.itemId, identity]))
      .digest('hex'),
    kind,
    summary: summary(text),
    status,
    evidence,
    source: {
      ...origin,
      ...extra,
      agent: item.agentId ? `${origin.agent}/${item.agentId}` : origin.agent,
      itemId: item.itemId,
      itemRevision: item.revision,
      actor,
      observedAt: item.observedAt
    },
    updatedAt: item.observedAt
  })
  if (body.kind === 'diff') {
    const paths = (body.paths ?? [body.path]).slice(0, 100).map((path) => redactString(path))
    return [
      make(
        'diff',
        'change',
        `Recorded code diff: ${paths.join(', ')}`,
        'verified',
        PROJECT_CONTEXT_EVIDENCE.diff,
        'tool',
        { paths, digest: body.patch.digest }
      )
    ]
  }
  if (body.kind === 'tool-call') {
    const command = nativeChatFullCommand(body.input)
    if (
      body.state === 'running' ||
      !command ||
      !/\b(test|tests|pytest|vitest|jest|verify|cargo test|go test)\b/i.test(command)
    ) {
      return []
    }
    const verified = Number.isSafeInteger(body.exitCode) && !body.endedAs
    const result = verified ? `exit ${body.exitCode}` : 'exit status unverified'
    return [
      make(
        'test',
        'test',
        `${result}: ${command}`,
        verified ? 'verified' : 'pending',
        verified ? PROJECT_CONTEXT_EVIDENCE.exit : PROJECT_CONTEXT_EVIDENCE.noExit,
        'tool',
        body.output ? { digest: body.output.digest } : {}
      )
    ]
  }
  if (body.kind !== 'message' || body.command || !['user', 'assistant'].includes(body.role)) {
    return []
  }
  if (body.role === 'assistant' && body.state === 'running' && body.completedAt === undefined) {
    return []
  }
  const fromUser = personal && body.role === 'user' && !body.from && body.typedBy?.by !== 'agent'
  const text =
    body.translationOriginal ??
    body.blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
  return messageStatements(text)
    .flatMap((line) => {
      const kind = category(line)
      if (!kind) {
        return []
      }
      const explicit =
        fromUser &&
        ['requirement', 'constraint', 'assignment'].includes(kind) &&
        !/[？?]|假如|如果|例如|比如|\b(if|perhaps|example)\b/i.test(line)
      return [
        make(
          `statement:${summary(line)}`,
          kind,
          line,
          explicit ? 'confirmed' : 'pending',
          explicit ? PROJECT_CONTEXT_EVIDENCE.user : PROJECT_CONTEXT_EVIDENCE.statement,
          fromUser ? 'user' : 'agent'
        )
      ]
    })
    .slice(0, MAX_MESSAGE_ITEMS)
}
