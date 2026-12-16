import type {
  AgentCliInstallSource,
  AgentCliUpdateAgent
} from '../../shared/agent-launch/installation/agent-cli-update'

export type AgentCliUpdateProgressStage = 'checking' | 'downloading' | 'verifying' | 'installing'

export type AgentCliUpdateProgressEvent = {
  agent: AgentCliUpdateAgent
  percent: number
  stage?: AgentCliUpdateProgressStage
}

const progressListeners = new Set<(event: AgentCliUpdateProgressEvent) => void>()

export function emitAgentCliUpdateProgress(event: AgentCliUpdateProgressEvent): void {
  const clamped = Math.max(0, Math.min(100, Math.round(event.percent)))
  const payload: AgentCliUpdateProgressEvent = {
    agent: event.agent,
    percent: clamped,
    ...(event.stage ? { stage: event.stage } : {})
  }
  for (const listener of progressListeners) {
    try {
      listener(payload)
    } catch {
      // Listener errors must never interrupt the updater.
    }
  }
}

export function onAgentCliUpdateProgress(
  listener: (event: AgentCliUpdateProgressEvent) => void
): () => void {
  progressListeners.add(listener)
  return () => progressListeners.delete(listener)
}

const PERCENT_PATTERN = /(\d{1,3}(?:\.\d+)?)\s*%/g
const TRAILING_PERCENT_PREFIX = /(?:^|\D)(\d{1,3}(?:\.\d{0,3})?)\s*$/

/** Extract the latest 0..99 percentage printed by a CLI updater chunk, or null when absent. */
export function extractProgressPercent(text: string): number | null {
  let latest: number | null = null
  for (const match of text.matchAll(PERCENT_PATTERN)) {
    const parsed = Number(match[1])
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      latest = Math.min(99, Math.round(parsed))
    }
  }
  return latest
}

/** Incremental percentage reader for one output stream; its carry never leaks into another stream. */
export function createProgressPercentReader(): { read(text: string): number | null } {
  let carry = ''
  return {
    read(text: string): number | null {
      const parsed = extractProgressPercent(carry + text)
      carry = TRAILING_PERCENT_PREFIX.exec(text)?.[1] ?? ''
      return parsed
    }
  }
}

export function detectAgentCliInstallSource(realPath: string): AgentCliInstallSource {
  const normalized = realPath.replaceAll('\\', '/')
  if (/\/node_modules\//i.test(normalized)) {
    return 'npm'
  }
  if (/\/(Caskroom|Cellar)\//i.test(normalized)) {
    return 'homebrew'
  }
  if (/Microsoft\/WinGet\/Packages\//i.test(normalized)) {
    return 'winget'
  }
  if (/\/(\.local\/bin|\.claude|\.gemini|Applications)\//i.test(normalized)) {
    return 'native'
  }
  return 'other'
}
