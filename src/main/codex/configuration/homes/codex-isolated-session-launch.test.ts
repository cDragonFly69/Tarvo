import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { agentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { CODEX_STRUCTURED_AGENT } from '../../structured/launch/codex-structured-agent-definition'
import { codexStructuredLaunchPart } from '../../structured/launch/codex-structured-launch-resolution'
import { SessionMcpTools } from '../../../mcp-servers/session-mcp-tools'
import { NO_LINKED_SKILLS } from '../../../native-chat/native-chat-skill-roots'
import { getSystemCodexHomePath } from './codex-home-paths'
import { prepareTavroIsolatedCodexHomeForLaunch } from './codex-isolated-home'
import {
  setupRuntimeHomeTest,
  teardownRuntimeHomeTest,
  testState
} from '../../../codex-accounts/runtime-home/runtime-home-service-test-harness'
import { resolveStructuredCodexAccountKind } from '../../../runtime/agent-session/environment/structured-agent-account-home'
import { AI_VAULT_AGENT_SOURCES } from '../../../ai-vault/discovery/session-scanner-agent-sources'
import { discoverFiles } from '../../../ai-vault/discovery/session-scanner-discovery'
import { sessionCandidatesFromDiscoveries } from '../../../ai-vault/discovery/session-scanner-candidates'
import { parseAgentSessionFile } from '../../../ai-vault/parsing/session-scanner-agent-parser'
import { resolveSessionFilePath } from '../../../native-chat/session-file-resolver'
import {
  CODEX_FIXTURE_SESSION_ID,
  codexFixture
} from '../../../ai-vault/scanners/codex/session-scanner-codex-fixtures'

vi.mock('electron', () => ({
  app: {
    getPath: () => testState.userDataDir
  }
}))
beforeEach(() => installFakeAppEnvironment({ getPath: () => testState.userDataDir }))

vi.mock(import('node:os'), async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    homedir: () => testState.fakeHomeDir
  }
})

function isolatedHome(): string {
  return join(testState.userDataDir, 'codex-home')
}

function codexRecord(accountHomePath: string): AgentSessionRecord {
  return {
    schemaVersion: 2,
    sessionId: 'codex-session-1',
    location: {
      executionHostId: LOCAL_EXECUTION_HOST_ID,
      wslDistro: null,
      workspaceId: 'workspace-1',
      workspaceKind: 'folder'
    },
    provider: 'codex',
    providerHandleChain: [],
    accountHome: agentSessionAccountHome(CODEX_STRUCTURED_AGENT, accountHomePath),
    lease: {
      sessionId: 'codex-session-1',
      runtimeKind: 'native',
      runtimeFence: 1,
      handoffStage: null,
      provenHandleLinkId: null,
      ownerProcess: null,
      reservedSpawnToken: null,
      leaseDeadlineAt: 0,
      lastRenewedAt: 0,
      handoffOperationId: null,
      claimKeyId: 'test',
      claimStatus: 'released',
      unreconciled: false,
      deathEvidence: null
    },
    createdAt: 1,
    updatedAt: 1
  }
}

async function launchCodex(
  record: AgentSessionRecord,
  prepareLaunchAccountHome?: () => Promise<ReturnType<typeof agentSessionAccountHome>>
) {
  const part = codexStructuredLaunchPart({
    resolveLaunchArgs: () => [],
    resolveCommand: () => ({ command: '/usr/bin/codex', prefixArgs: [] }),
    savedSession: { hasProviderTurn: async () => false },
    ...(prepareLaunchAccountHome
      ? { prepareLaunchAccountHome: async () => prepareLaunchAccountHome() }
      : {})
  })
  const launchDirectory = join(testState.userDataDir, 'project')
  mkdirSync(launchDirectory, { recursive: true })
  return part(
    {
      record,
      launchDirectory: async () => launchDirectory,
      baseEnvironment: async () => ({}),
      launchEnv: () => ({}),
      environment: async () => ({}),
      visuals: async () => null,
      instructions: async () => null,
      toolServers: async () => SessionMcpTools.none,
      linkedSkills: async () => NO_LINKED_SKILLS,
      linkedSkillsRefused: () => undefined,
      commandSettings: () => ({}),
      readOnly: null,
      toolFree: false
    },
    {
      sessionId: 'codex-session-1',
      workspaceId: 'workspace-1',
      hostId: LOCAL_EXECUTION_HOST_ID,
      agent: 'codex',
      providerHandle: null
    }
  )
}

describe('Codex structured session isolation', () => {
  beforeEach(() => {
    setupRuntimeHomeTest()
    mkdirSync(getSystemCodexHomePath(), { recursive: true })
    writeFileSync(join(getSystemCodexHomePath(), 'config.toml'), 'model = "gpt-5.4"\n')
  })

  afterEach(() => {
    teardownRuntimeHomeTest()
  })

  it('injects the isolated CODEX_HOME for normal chat and bot worker launches', async () => {
    const home = await prepareTavroIsolatedCodexHomeForLaunch()
    const record = codexRecord(getSystemCodexHomePath())
    const part = await launchCodex(record, async () =>
      agentSessionAccountHome(CODEX_STRUCTURED_AGENT, home)
    )
    expect(part.launch.codexHome).toBe(isolatedHome())
    expect(part.env.CODEX_HOME).toBe(isolatedHome())
    expect(part.launch.codexHome).not.toBe(getSystemCodexHomePath())
  })

  it('keeps a legacy record on the isolated home even without account-preparation', async () => {
    const part = await launchCodex(codexRecord(getSystemCodexHomePath()))
    expect(part.launch.codexHome).toBe(isolatedHome())
    expect(part.env.CODEX_HOME).toBe(isolatedHome())
    expect(resolveStructuredCodexAccountKind(isolatedHome(), {})).toBe('system')
  })

  it('exposes the isolated home on scanner roots and restores isolated plus legacy history', async () => {
    const isolatedSessions = join(isolatedHome(), 'sessions')
    const legacySessions = join(getSystemCodexHomePath(), 'sessions')
    const fixture = codexFixture()
    const isolatedFile = join(isolatedSessions, '2026', '05', '01', fixture.fileName)
    mkdirSync(join(isolatedSessions, '2026', '05', '01'), { recursive: true })
    writeFileSync(isolatedFile, `${fixture.seedLines.join('\n')}\n`)
    const legacyId = '019f0000-1111-7222-8333-555555555555'
    const legacyFile = join(
      legacySessions,
      '2026',
      '05',
      '01',
      `rollout-2026-05-01T10-00-00-${legacyId}.jsonl`
    )
    mkdirSync(join(legacySessions, '2026', '05', '01'), { recursive: true })
    writeFileSync(
      legacyFile,
      `${JSON.stringify({
        timestamp: '2026-05-01T10:00:00.000Z',
        type: 'session_meta',
        payload: { id: legacyId, cwd: '/repo/legacy' }
      })}\n`
    )

    const codexSource = AI_VAULT_AGENT_SOURCES.codex
    expect(codexSource).toBeDefined()
    if (!codexSource) {
      throw new Error('Codex session source is not registered')
    }
    const roots = codexSource.rootDirs({}, [])
    expect(roots).toContain(isolatedSessions)
    expect(roots).toContain(legacySessions)

    const issues: { agent: 'codex'; path: string; message: string }[] = []
    const isolatedDiscovery = await discoverFiles({
      rootDir: isolatedSessions,
      limit: 10,
      agent: 'codex',
      issues,
      extensions: ['.jsonl', '.zst']
    })
    const legacyDiscovery = await discoverFiles({
      rootDir: legacySessions,
      limit: 10,
      agent: 'codex',
      issues,
      extensions: ['.jsonl', '.zst']
    })
    const candidates = await sessionCandidatesFromDiscoveries(
      [isolatedDiscovery, legacyDiscovery],
      { defaultCodexHomeDir: getSystemCodexHomePath() }
    )
    const isolatedCandidate = candidates.find((candidate) => candidate.file.path === isolatedFile)
    const legacyCandidate = candidates.find((candidate) => candidate.file.path === legacyFile)
    expect(isolatedCandidate?.codexHome).toBe(isolatedHome())
    expect(legacyCandidate?.codexHome).toBeNull()

    const parsed = isolatedCandidate
      ? await parseAgentSessionFile(isolatedCandidate, process.platform)
      : null
    expect(parsed?.sessionId).toBe(CODEX_FIXTURE_SESSION_ID)
    expect(await resolveSessionFilePath('codex', CODEX_FIXTURE_SESSION_ID)).toBe(isolatedFile)
    expect(await resolveSessionFilePath('codex', legacyId)).toBe(legacyFile)
  })
})
vi.mock('../../trust/project-trust/codex-project-trust-worker-spawn', async () => ({
  spawnCodexProjectTrustWorker: (
    await import('../../trust/project-trust/codex-project-trust-worker.test-fixture')
  ).codexProjectTrustTestWorker.factory
}))
