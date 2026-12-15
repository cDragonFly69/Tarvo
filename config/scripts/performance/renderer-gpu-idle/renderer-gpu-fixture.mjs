import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const GROUPS = [
  {
    id: 'visible-idle',
    label: '前台静止 × 无工具事件',
    windowMode: 'visible',
    events: false
  },
  {
    id: 'visible-events',
    label: '前台静止 × 固定速率工具事件',
    windowMode: 'visible',
    events: true
  },
  {
    id: 'hidden-idle',
    label: '隐藏/最小化 × 无工具事件',
    windowMode: 'hidden',
    events: false
  },
  {
    id: 'hidden-events',
    label: '隐藏/最小化 × 固定速率工具事件',
    windowMode: 'hidden',
    events: true
  }
]

export const GROUP_IDS = GROUPS.map((group) => group.id)
export const WINDOW_BOUNDS = { x: 40, y: 40, width: 1280, height: 800 }
export const CHAT_READY_MARKER = 'IDLE-READY-MARKER'
export const DEFAULT_EVENT_INTERVAL_MS = 250

export function groupById(id) {
  const group = GROUPS.find((candidate) => candidate.id === id)
  if (!group) {
    throw new Error(`Unknown group ${id}; expected ${GROUP_IDS.join(', ')}`)
  }
  return group
}

export function makeCompletedOnboardingProfile() {
  return {
    settings: {
      uiLanguage: 'en',
      telemetry: {
        optedIn: true,
        installId: '00000000-0000-4000-8000-000000000000',
        existedBeforeTelemetryRelease: false
      }
    },
    onboarding: {
      flowVersion: 2,
      closedAt: 1,
      outcome: 'completed',
      lastCompletedStep: 3
    },
    ui: {
      featureTipsSeenIds: [
        'chat-ui-here',
        'chat-ui-here-rollout-v1',
        'chat-ui-here-v2',
        'bots-teammate',
        'agent-session-search',
        'tavro-cli',
        'cmd-j-palette',
        'voice-dictation'
      ],
      contextualToursSeenIds: [
        'workspace-board',
        'browser',
        'browser-extensions',
        'tasks',
        'automations',
        'workspace-creation'
      ],
      contextualToursAutoEligible: false,
      projectOrderManualDefaultNoticeDismissed: true,
      worktreeCardsIntroNoticeSeen: true,
      browserImportHintHidden: true,
      usagePercentageDisplayChangeNoticeDismissed: true,
      statusBarCompactChangeNoticeDismissed: true,
      codexTerminalServerIsolationNoticeSeen: true
    }
  }
}

export function createFixtureRepo() {
  const repoDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-renderer-gpu-idle-repo-'))
  execFileSync('git', ['init'], { cwd: repoDir, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.email', 'perf@test.local'], {
    cwd: repoDir,
    stdio: 'ignore'
  })
  execFileSync('git', ['config', 'user.name', 'Renderer GPU Benchmark'], {
    cwd: repoDir,
    stdio: 'ignore'
  })
  writeFileSync(path.join(repoDir, 'README.md'), '# Tavro renderer/GPU idle benchmark\n')
  writeFileSync(
    path.join(repoDir, 'package.json'),
    `${JSON.stringify({ private: true }, null, 2)}\n`
  )
  mkdirSync(path.join(repoDir, 'src'), { recursive: true })
  writeFileSync(path.join(repoDir, 'src', 'index.ts'), 'export const rendererGpuFixture = true\n')
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'Initial renderer GPU fixture'], {
    cwd: repoDir,
    stdio: 'ignore'
  })
  return repoDir
}

function transcriptRecord({ type, uuid, message, timestamp, sessionId, cwd }) {
  return {
    parentUuid: null,
    isSidechain: false,
    type,
    uuid,
    timestamp: new Date(timestamp).toISOString(),
    sessionId,
    cwd,
    message
  }
}

export function seedCompletedChatTranscript({ filePath, sessionId, cwd, turns = 12 }) {
  const startedAt = Date.parse('2026-12-15T10:00:00.000Z')
  const records = []
  let sequence = 0
  const push = (type, message, extra = {}) => {
    records.push(
      transcriptRecord({
        type,
        uuid: extra.uuid ?? `seed-${sequence}`,
        message,
        timestamp: startedAt + sequence * 1000,
        sessionId,
        cwd
      })
    )
    sequence += 1
  }
  for (let turn = 0; turn < turns; turn += 1) {
    push('user', { role: 'user', content: `Inspect the repository step ${turn}.` })
    push('assistant', {
      id: `seed-assistant-${turn}`,
      role: 'assistant',
      model: 'claude-opus-4',
      content: [
        { type: 'text', text: `Checking step ${turn}.` },
        {
          type: 'tool_use',
          id: `toolu_seed_${turn}`,
          name: 'Bash',
          input: { command: `ls -la src/step-${turn}` }
        }
      ]
    })
    push('user', {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: `toolu_seed_${turn}`,
          content: `result ${turn} ${'line '.repeat(20)}`,
          is_error: false
        }
      ]
    })
    push('assistant', {
      id: `seed-assistant-done-${turn}`,
      role: 'assistant',
      model: 'claude-opus-4',
      content: [{ type: 'text', text: `Step ${turn} finished.` }]
    })
  }
  push('assistant', {
    id: `seed-assistant-final`,
    role: 'assistant',
    model: 'claude-opus-4',
    content: [{ type: 'text', text: `${CHAT_READY_MARKER} Chat fixture is idle.` }]
  })
  writeFileSync(filePath, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`)
  return { records: records.length, turns }
}

export function appendToolEvent({ filePath, sessionId, cwd, eventIndex, now = Date.now() }) {
  const callNumber = Math.floor(eventIndex / 2)
  const isCall = eventIndex % 2 === 0
  const record = isCall
    ? transcriptRecord({
        type: 'assistant',
        uuid: `live-call-${callNumber}`,
        timestamp: now,
        sessionId,
        cwd,
        message: {
          id: `live-call-msg-${callNumber}`,
          role: 'assistant',
          model: 'claude-opus-4',
          content: [
            {
              type: 'tool_use',
              id: `toolu_live_${callNumber}`,
              name: 'Bash',
              input: { command: `echo live-event-${callNumber}` }
            }
          ]
        }
      })
    : transcriptRecord({
        type: 'user',
        uuid: `live-result-${callNumber}`,
        timestamp: now,
        sessionId,
        cwd,
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: `toolu_live_${callNumber}`,
              content: `live result ${callNumber}`,
              is_error: false
            }
          ]
        }
      })
  appendFileSync(filePath, `${JSON.stringify(record)}\n`)
  return { eventIndex, kind: isCall ? 'tool_call' : 'tool_result', callNumber }
}

export function launchArgs(root) {
  const keychainArgs =
    process.platform === 'darwin' ? ['--password-store=basic', '--use-mock-keychain'] : []
  if (process.platform === 'darwin') {
    return [...keychainArgs, root, '-ApplePersistenceIgnoreState', 'YES']
  }
  return [...keychainArgs, root]
}

export function launchEnv({ cleanEnv, userDataDir, isolatedHome }) {
  return {
    ...cleanEnv,
    NODE_ENV: 'development',
    TAVRO_BACKGROUND_LAUNCH: '1',
    TAVRO_E2E_HEADLESS: '1',
    TAVRO_E2E_USER_DATA_DIR: userDataDir,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    TAVRO_E2E_HOME_DIR: isolatedHome,
    ...(process.platform === 'darwin' ? { TAVRO_DISABLE_MACOS_LOGIN_SHELL: '1' } : {})
  }
}

export function cleanInheritedEnv() {
  const { ELECTRON_RUN_AS_NODE, CODEX_HOME, TAVRO_CODEX_HOME, ...cleanEnv } = process.env
  void ELECTRON_RUN_AS_NODE
  void CODEX_HOME
  void TAVRO_CODEX_HOME
  return cleanEnv
}

export function gitHead(root) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

export function currentGitStatus(root) {
  try {
    return execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

export function readTranscriptLineCount(filePath) {
  try {
    return readFileSync(filePath, 'utf8')
      .split('\n')
      .filter((line) => line.trim()).length
  } catch {
    return 0
  }
}
