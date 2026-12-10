import type { IPty } from 'node-pty'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { ProcessTableReader } from '../../pty/process-retirement/pty-descendant-fresh-table'
import type { DescendantTreeVerdict } from '../../pty/process-retirement/pty-descendant-exit-verification'
import {
  clearPtyState,
  ptyAgentSessionIds,
  ptyIncarnations,
  ptyPhysicalExits,
  ptyProcesses,
  ptyShutdownOperations
} from './local-pty-provider-state'
import { activateLocalPtySession } from './local-pty-session-activation'
import { createPtyPhysicalExit, shutdownLocalPty } from './local-pty-termination'

const { readFreshProcessTable, verifyDescendants } = vi.hoisted(() => ({
  readFreshProcessTable: vi.fn<ProcessTableReader>(),
  verifyDescendants: vi.fn<() => Promise<DescendantTreeVerdict>>()
}))
vi.mock('../../pty/process-retirement/pty-descendant-fresh-table', () => ({
  DESCENDANT_SNAPSHOT_TIMEOUT_MS: 1_000,
  readFreshProcessTable
}))
vi.mock('../../daemon/sessions/terminal-descendant-shutdown', () => ({
  terminateShutdownDescendants: verifyDescendants
}))
vi.mock('../../pty/process-retirement/posix-pty-process-groups', () => ({
  forceKillPosixPtyProcessGroupsSync: (_pid: number, closeRoot: () => void) => closeRoot(),
  forceKillPosixPtyProcessGroups: () => {
    throw new Error('Unexpected force-kill timer in synthetic PTY test')
  }
}))

vi.mock('../../pty/process-retirement/pty-master-foreground-observation', () => ({
  ptyForegroundGroupReader: () => unsupportedPtyOperation
}))

const PTY_ID = 'r06-fixture'
const OLD_PID = 10001
const NEW_PID = 10003

function processTable(pid: number) {
  const startedAt = 'Tue Jul 14 12:00:00 2026'
  return {
    capturedAtMs: 1_800_000_000_000,
    rows: [
      { pid, ppid: 1, pgid: pid, startedAt },
      { pid: pid + 1, ppid: pid, pgid: pid + 1, startedAt }
    ]
  }
}

function unsupportedPtyOperation(): never {
  throw new Error('Unexpected operation on a synthetic PTY')
}

function subscribeToSyntheticPty() {
  return { dispose() {} }
}

function installRoot(
  pid = OLD_PID,
  { exitsOnRequest = true, agent = true }: { exitsOnRequest?: boolean; agent?: boolean } = {}
) {
  const closeRequested = Promise.withResolvers<void>()
  const exit = (): void => {
    if (ptyProcesses.get(PTY_ID) !== proc) {
      throw new Error('Only the owned synthetic root may report exit')
    }
    ptyPhysicalExits.get(PTY_ID)?.markExited()
    clearPtyState(PTY_ID)
  }
  const kill = vi.fn<(signal?: string) => void>(() => {
    closeRequested.resolve()
    if (exitsOnRequest) {
      exit()
    }
  })
  const proc = {
    pid,
    cols: 80,
    rows: 24,
    process: 'synthetic shell',
    handleFlowControl: false,
    onData: subscribeToSyntheticPty,
    onExit: subscribeToSyntheticPty,
    resize: unsupportedPtyOperation,
    clear: unsupportedPtyOperation,
    write: unsupportedPtyOperation,
    kill,
    pause: unsupportedPtyOperation,
    resume: unsupportedPtyOperation
  } satisfies IPty

  ptyProcesses.set(PTY_ID, proc)
  ptyIncarnations.set(PTY_ID, String(pid))
  if (agent) {
    ptyAgentSessionIds.add(PTY_ID)
  }
  createPtyPhysicalExit(PTY_ID)
  return { proc, kill, closeRequested: closeRequested.promise, exit }
}

function expectIncomplete(stopped: Promise<void>, verdict: 'live' | 'unverifiable') {
  return expect(stopped).rejects.toMatchObject({
    code: 'LOCAL_PTY_DESCENDANT_SHUTDOWN_INCOMPLETE',
    verdict
  })
}

function activateSyntheticSuccessor(template: IPty) {
  const kill = vi.fn(unsupportedPtyOperation)
  const onExit = vi.fn<IPty['onExit']>(subscribeToSyntheticPty)
  const proc = { ...template, pid: NEW_PID, kill, onExit } satisfies IPty
  const cwd = '/__tavro_r06_synthetic__'
  activateLocalPtySession({
    id: PTY_ID,
    incarnationId: 'synthetic-successor',
    spawn: { cols: 80, rows: 24, cwd },
    getOptions: () => ({}),
    plan: {
      startupAgentRecognition: null,
      defaultCwd: cwd,
      cwd,
      wslInfo: null,
      worktreeWslContext: undefined,
      preferredWslContext: undefined,
      launchWslContext: undefined,
      shellPath: cwd + '/sh',
      shellArgs: [],
      effectiveCwd: cwd,
      validationCwd: cwd,
      startupCommandDeliveredInShellArgs: false,
      windowsFallbackAttempts: [],
      shellReadyLaunch: null,
      getFallbackShellReadyConfig: undefined,
      primaryPreLaunchEnv: {},
      isWslShell: false,
      launchWslDistro: null
    },
    env: {},
    proc,
    reportsChildExitStatus: true,
    spawnedWslDistro: undefined
  })
  const [listener] = onExit.mock.calls[0]!
  const close = () => {
    if (ptyProcesses.get(PTY_ID) === proc) {
      listener({ exitCode: 0 })
    }
  }
  onTestFinished(close)
  return { proc, kill, close }
}

describe.skipIf(process.platform === 'win32')('local PTY immediate descendant verification', () => {
  beforeEach(() => {
    readFreshProcessTable.mockReset().mockResolvedValue(processTable(OLD_PID))
    verifyDescendants.mockReset().mockResolvedValue('exited')
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('OS signals are forbidden in this synthetic test')
    })
  })

  afterEach(() => {
    clearPtyState(PTY_ID)
    vi.restoreAllMocks()
  })

  it('acknowledges a proven stop after the tracked root exits', async () => {
    const root = installRoot(OLD_PID, { exitsOnRequest: false })
    const stopped = shutdownLocalPty(PTY_ID, { immediate: true })
    await root.closeRequested
    root.exit()
    await expect(stopped).resolves.toBeUndefined()
  })

  it('does not acknowledge an empty projection when duplicate rows make the root ambiguous', async () => {
    installRoot()
    const capture = processTable(OLD_PID)
    readFreshProcessTable.mockResolvedValue({
      ...capture,
      rows: [...capture.rows, ...capture.rows.slice(0, 1)]
    })

    await expectIncomplete(shutdownLocalPty(PTY_ID, { immediate: true }), 'unverifiable')
  })

  it('does not acknowledge a strict stop without a process snapshot', async () => {
    installRoot()
    readFreshProcessTable.mockRejectedValue(new Error('Synthetic process snapshot unavailable'))

    await expectIncomplete(shutdownLocalPty(PTY_ID, { immediate: true }), 'unverifiable')
    expect(ptyProcesses.has(PTY_ID)).toBe(false)
  })

  it('does not confirm a stop when capture returns after its old root lost ownership', async () => {
    const first = installRoot(OLD_PID, { exitsOnRequest: false })
    const captureStarted = Promise.withResolvers<void>()
    const capture = Promise.withResolvers<Awaited<ReturnType<ProcessTableReader>>>()
    readFreshProcessTable.mockImplementationOnce(() => {
      captureStarted.resolve()
      return capture.promise
    })
    const stopped = expectIncomplete(shutdownLocalPty(PTY_ID, { immediate: true }), 'unverifiable')

    await captureStarted.promise
    first.exit()
    const successor = installRoot(NEW_PID, { exitsOnRequest: false })
    capture.resolve(processTable(OLD_PID))
    await stopped

    expect(readFreshProcessTable).toHaveBeenCalledTimes(1)
    expect(verifyDescendants).not.toHaveBeenCalled()
    expect(first.kill).not.toHaveBeenCalled()
    expect(successor.kill).not.toHaveBeenCalled()
    expect(ptyProcesses.get(PTY_ID)).toBe(successor.proc)
  })

  it('does not confirm a tree when strict stop joins an unverified ordinary shell close', async () => {
    const root = installRoot(OLD_PID, { exitsOnRequest: false, agent: false })
    const graceful = shutdownLocalPty(PTY_ID, { immediate: false })
    await root.closeRequested
    const stopped = expectIncomplete(shutdownLocalPty(PTY_ID, { immediate: true }), 'unverifiable')
    root.exit()

    await expect(graceful).resolves.toBeUndefined()
    await stopped
    expect(readFreshProcessTable).not.toHaveBeenCalled()
    expect(verifyDescendants).not.toHaveBeenCalled()
  })

  it.each(['live', 'unverifiable'] as const)(
    'does not acknowledge the stop for descendant verdict %s even after the root exits',
    async (verdict) => {
      installRoot()
      verifyDescendants.mockResolvedValue(verdict)
      await expectIncomplete(shutdownLocalPty(PTY_ID, { immediate: true }), verdict)
      // The root genuinely retired; only the tree result is incomplete.
      expect(ptyProcesses.has(PTY_ID)).toBe(false)
    }
  )

  it('lets a graceful request settle its root while later immediate requests share the old proof', async () => {
    const root = installRoot(OLD_PID, { exitsOnRequest: false })
    const tree = Promise.withResolvers<DescendantTreeVerdict>()
    verifyDescendants.mockReturnValue(tree.promise)
    const graceful = shutdownLocalPty(PTY_ID, { immediate: false })
    await root.closeRequested
    const immediate = expect(shutdownLocalPty(PTY_ID, { immediate: true })).rejects.toMatchObject({
      verdict: 'unverifiable'
    })
    root.exit()
    await expect(graceful).resolves.toBeUndefined()
    const immediateAfterRoot = expect(
      shutdownLocalPty(PTY_ID, { immediate: true })
    ).rejects.toMatchObject({ verdict: 'unverifiable' })
    tree.resolve('unverifiable')
    await Promise.all([immediate, immediateAfterRoot])
  })

  it.each(['the original root', 'a naturally exited successor'] as const)(
    'scopes the first immediate stop after %s',
    async (lastRoot) => {
      const root = installRoot(OLD_PID, { exitsOnRequest: false })
      const proof = Promise.withResolvers<DescendantTreeVerdict>()
      onTestFinished(() => proof.resolve('live'))
      verifyDescendants.mockReturnValueOnce(proof.promise)
      const graceful = shutdownLocalPty(PTY_ID, { immediate: false })
      try {
        await root.closeRequested
        root.exit()
        await graceful
        if (lastRoot === 'a naturally exited successor') {
          const successor = activateSyntheticSuccessor(root.proc)
          expect(ptyProcesses.get(PTY_ID)).toBe(successor.proc)
          successor.close()
          expect(ptyProcesses.has(PTY_ID)).toBe(false)
          const result = await Promise.race([
            shutdownLocalPty(PTY_ID, { immediate: true }).then(() => 'closed'),
            new Promise<string>((resolve) => setImmediate(resolve, 'waiting for old proof'))
          ])
          expect(result).toBe('closed')
          expect(successor.kill).not.toHaveBeenCalled()
        } else {
          const stopped = expectIncomplete(shutdownLocalPty(PTY_ID, { immediate: true }), 'live')
          proof.resolve('live')
          await stopped
        }
        expect(readFreshProcessTable).toHaveBeenCalledTimes(1)
        expect(verifyDescendants).toHaveBeenCalledTimes(1)
        expect(root.kill).toHaveBeenCalledTimes(1)
      } finally {
        proof.resolve('live')
        if (ptyProcesses.get(PTY_ID) === root.proc) {
          root.exit()
        }
      }
    }
  )

  it('leaves a same-id successor on its own stop result while the old tree settles', async () => {
    const firstRoot = installRoot(OLD_PID, { exitsOnRequest: false })
    const oldTree = Promise.withResolvers<DescendantTreeVerdict>()
    const newTree = Promise.withResolvers<DescendantTreeVerdict>()
    verifyDescendants.mockReturnValueOnce(oldTree.promise).mockReturnValueOnce(newTree.promise)
    const graceful = shutdownLocalPty(PTY_ID, {})
    await firstRoot.closeRequested
    const oldStop = expect(shutdownLocalPty(PTY_ID, { immediate: true })).rejects.toMatchObject({
      verdict: 'live'
    })
    firstRoot.exit()
    await graceful

    const successor = installRoot(NEW_PID)
    readFreshProcessTable.mockResolvedValue(processTable(NEW_PID))
    const newStop = expect(shutdownLocalPty(PTY_ID, { immediate: true })).resolves.toBeUndefined()
    oldTree.resolve('live')
    try {
      await oldStop
      expect(ptyShutdownOperations.get(PTY_ID)?.proc).toBe(successor.proc)
    } finally {
      newTree.resolve('exited')
      await newStop
    }
    expect(ptyProcesses.has(PTY_ID)).toBe(false)
  })
})
