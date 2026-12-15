#!/usr/bin/env node
// A/B benchmark for collapsed project cards keeping hidden session rows alive.
import { _electron as electron } from '@stablyai/playwright-test'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  classify,
  descendantsOf,
  readProcessRows,
  sampleProcessTreeUntilWorkloadsComplete,
  terminateProcesses
} from '../idle-cpu/idle-cpu-process-sampling.mjs'
import {
  collectHiddenFixtureState,
  configureHiddenExpansionArm,
  installHiddenSessionRenderProbe,
  replayHiddenSessionEvents,
  seedHiddenSessionFixture
} from './hidden-session-render-page.mjs'
import {
  SESSIONS_PER_WORKTREE,
  WORKTREE_COUNT,
  createFixtureRepo,
  currentGitStatus,
  gitHead,
  launchArgs,
  launchEnv,
  makeCompletedOnboardingProfile
} from './hidden-session-render-fixture.mjs'
import {
  aggregateJsonl,
  commitClusters,
  diffCounters,
  summarizeRounds,
  summarizeSampledPhase
} from './hidden-session-render-report.mjs'

const ROOT = path.resolve(import.meta.dirname, '../../../..')

function parseArgs(argv) {
  const options = {
    arms: ['A', 'B'],
    rounds: 5,
    roundNumbers: null,
    idleMs: 70_000,
    eventPhaseMs: 50_000,
    settleMs: 6_000,
    eventCount: 30,
    output: null,
    resultsJsonl: null,
    aggregate: null,
    skipBuild: false,
    headful: false,
    intervalMs: 1_000,
    warmupMs: 3_000
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const readValue = () => {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error(`Missing value for ${arg}`)
      }
      index += 1
      return value
    }
    if (arg === '--') {
      continue
    } else if (arg === '--arms') {
      options.arms = readValue()
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    } else if (arg === '--rounds') {
      options.rounds = Number(readValue())
    } else if (arg === '--round-numbers') {
      options.roundNumbers = readValue()
        .split(',')
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isFinite(value))
    } else if (arg === '--idle-ms') {
      options.idleMs = Number(readValue())
    } else if (arg === '--event-phase-ms') {
      options.eventPhaseMs = Number(readValue())
    } else if (arg === '--settle-ms') {
      options.settleMs = Number(readValue())
    } else if (arg === '--event-count') {
      options.eventCount = Number(readValue())
    } else if (arg === '--interval-ms') {
      options.intervalMs = Number(readValue())
    } else if (arg === '--warmup-ms') {
      options.warmupMs = Number(readValue())
    } else if (arg === '--output') {
      options.output = readValue()
    } else if (arg === '--results-jsonl') {
      options.resultsJsonl = readValue()
    } else if (arg === '--aggregate') {
      options.aggregate = readValue()
    } else if (arg === '--skip-build') {
      options.skipBuild = true
    } else if (arg === '--headful') {
      options.headful = true
    } else if (arg === '--help') {
      printUsage()
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  for (const key of [
    'rounds',
    'idleMs',
    'eventPhaseMs',
    'settleMs',
    'eventCount',
    'intervalMs',
    'warmupMs'
  ]) {
    if (!Number.isFinite(options[key]) || options[key] < 0) {
      throw new Error(`Invalid --${key}: ${options[key]}`)
    }
  }
  if (options.arms.some((arm) => arm !== 'A' && arm !== 'B')) {
    throw new Error('--arms accepts only A and B')
  }
  if (options.eventPhaseMs <= 0 || options.settleMs >= options.eventPhaseMs) {
    throw new Error('--settle-ms must be smaller than --event-phase-ms')
  }
  return options
}

function printUsage() {
  console.log(
    `Usage: node config/scripts/performance/sidebar-render/run-hidden-session-render-benchmark.mjs [options]\n\n` +
      `  --arms A,B              Arms to run (default A,B)\n` +
      `  --rounds <n>            Number of rounds per arm (default 5)\n` +
      `  --round-numbers 1,2     Subset of round numbers to run\n` +
      `  --idle-ms <n>           Idle phase duration per round (default 70000)\n` +
      `  --event-phase-ms <n>    Event replay phase duration per round (default 50000)\n` +
      `  --settle-ms <n>         Trailing quiet time inside event phase (default 6000)\n` +
      `  --event-count <n>       Simulated session status events per round (default 30)\n` +
      `  --interval-ms <n>       Process CPU sampling interval (default 1000)\n` +
      `  --warmup-ms <n>         Settle time after opening/closing cards (default 3000)\n` +
      `  --skip-build            Reuse out/main/index.js\n` +
      `  --output <path>         Write JSON result for this run\n` +
      `  --results-jsonl <path>  Append one JSON line per completed round\n` +
      `  --aggregate <jsonl>     Aggregate a JSONL file into --output\n`
  )
}

function buildAppIfNeeded(skipBuild) {
  const mainPath = path.join(ROOT, 'out', 'main', 'index.js')
  if (skipBuild) {
    if (!existsSync(mainPath)) {
      throw new Error(`--skip-build requested, but ${mainPath} does not exist`)
    }
    return mainPath
  }
  console.log('[hidden-session-render] building Electron app with electron-vite --mode e2e')
  execFileSync(
    process.execPath,
    [
      path.join(
        ROOT,
        'config',
        'scripts',
        'desktop-build',
        'execution',
        'run-electron-vite-build.mjs'
      ),
      '--mode',
      'e2e'
    ],
    {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, VITE_EXPOSE_STORE: 'true' }
    }
  )
  return mainPath
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function forceKillProcessTree(pid) {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      process.kill(-pid, 'SIGKILL')
    }
  } catch {}
}

function descendantRendererCount(rootPid) {
  return descendantsOf(readProcessRows(), rootPid).filter(
    (row) => classify(row, rootPid) === 'renderer'
  ).length
}

async function runRound({ group, round, options, mainPath }) {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-perf2-hidden-render-userdata-'))
  const { repoDir, cleanupDirs } = createFixtureRepo()
  writeFileSync(
    path.join(userDataDir, 'orca-data.json'),
    `${JSON.stringify(makeCompletedOnboardingProfile(), null, 2)}\n`
  )
  const {
    ELECTRON_RUN_AS_NODE,
    CODEX_HOME: _codexHome,
    TAVRO_CODEX_HOME: _tavroCodexHome,
    ...cleanEnv
  } = process.env
  void ELECTRON_RUN_AS_NODE
  void _codexHome
  void _tavroCodexHome
  const isolatedHome = path.join(userDataDir, 'home')
  mkdirSync(isolatedHome, { recursive: true })
  const startedAtIso = new Date().toISOString()
  let app
  let rootPid = null
  let launchedProcesses = []
  try {
    app = await electron.launch({
      args: launchArgs(mainPath, options.headful),
      env: launchEnv(cleanEnv, userDataDir, isolatedHome, options.headful)
    })
    rootPid = app.process().pid
    const page = await app.firstWindow({ timeout: 120_000 })
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(() => Boolean(window.__store), null, { timeout: 30_000 })
    await page.waitForFunction(
      () => window.__store?.getState().workspaceSessionReady === true,
      null,
      { timeout: 60_000 }
    )
    await page.evaluate(installHiddenSessionRenderProbe)
    const fixture = await page.evaluate(seedHiddenSessionFixture, {
      repoPath: repoDir,
      sessionsPerWorktree: SESSIONS_PER_WORKTREE
    })
    if (
      fixture.worktreeCount !== WORKTREE_COUNT ||
      fixture.sessionCount !== WORKTREE_COUNT * SESSIONS_PER_WORKTREE
    ) {
      throw new Error(
        `Unexpected fixture size: worktrees=${fixture.worktreeCount} sessions=${fixture.sessionCount}`
      )
    }
    await page.waitForFunction(
      (expectedWorktrees) =>
        document.querySelectorAll('[data-worktree-card-surface]').length >= expectedWorktrees &&
        document.querySelectorAll('.compact-agent-summary-button').length >= expectedWorktrees &&
        document.querySelector('[data-worktree-sidebar]') !== null,
      WORKTREE_COUNT,
      { timeout: 60_000 }
    )
    await sleep(500)
    let expansionSetup = null
    if (group === 'B') {
      expansionSetup = await page.evaluate(configureHiddenExpansionArm, {
        worktreeIds: fixture.worktrees.map((worktree) => worktree.id),
        settleMs: 600
      })
    }
    await sleep(options.warmupMs)
    const fixtureState = await page.evaluate(collectHiddenFixtureState)
    const measurementStart = await page.evaluate(() => window.__perf2Probe.resetMeasurement())
    if (descendantRendererCount(rootPid) === 0) {
      throw new Error('No Electron renderer process found in descendant tree')
    }
    const idleWorkload = page.evaluate(
      (ms) => new Promise((resolve) => setTimeout(() => resolve({ finished: true }), ms)),
      options.idleMs
    )
    const idleSampled = await sampleProcessTreeUntilWorkloadsComplete({
      rootPid,
      requestedDurationMs: options.idleMs,
      intervalMs: options.intervalMs,
      workloadPromise: idleWorkload,
      maxWorkloadOverrunMs: 30_000
    })
    const idleEnd = await page.evaluate(() => window.__perf2Probe.snapshot())
    await page.evaluate(() => window.__perf2Probe.setPhase('events'))
    const eventsStart = await page.evaluate(() => window.__perf2Probe.snapshot())
    const eventWorkload = page.evaluate(replayHiddenSessionEvents, {
      sessions: fixture.sessions,
      eventCount: options.eventCount,
      eventSpanMs: options.eventPhaseMs - options.settleMs,
      totalMs: options.eventPhaseMs
    })
    const eventsSampled = await sampleProcessTreeUntilWorkloadsComplete({
      rootPid,
      requestedDurationMs: options.eventPhaseMs,
      intervalMs: options.intervalMs,
      workloadPromise: eventWorkload,
      maxWorkloadOverrunMs: 30_000
    })
    const eventsEnd = await page.evaluate(() => window.__perf2Probe.snapshot())
    const fixtureStateAfter = await page.evaluate(collectHiddenFixtureState)
    const idleMetrics = diffCounters(measurementStart, idleEnd)
    const eventsMetrics = diffCounters(eventsStart, eventsEnd)
    const phaseMetrics = (metrics) => ({
      commits: metrics.commits,
      renderedFibers: metrics.renderedFibers,
      listenerCallsByCategory: metrics.listenerCallsByCategory,
      notifiedChannelsByCategory: metrics.notifiedChannelsByCategory,
      notifyCalls: metrics.notifyCalls,
      domMutations: metrics.domMutations,
      longTasks: metrics.longTasks,
      commitClusters: commitClusters(metrics.commitTimes),
      commitCountInClusterWindow: metrics.commitTimes.length
    })
    const snapshotView = (snapshot) => ({
      dom: snapshot.dom,
      activeProjectionListenersByCategory: snapshot.activeProjectionListenersByCategory,
      activeProjectionListenerTotal: snapshot.activeProjectionListenerTotal,
      zustandActiveSubscriptions: snapshot.counters.zustandActiveSubscriptions
    })
    return {
      benchmark: 'tavro-hidden-session-render',
      arm: group,
      round,
      startedAt: startedAtIso,
      commit: gitHead(ROOT),
      dirty: currentGitStatus(ROOT).length > 0,
      host: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        cpuModel: os.cpus()[0]?.model ?? null,
        logicalCpus: os.cpus().length,
        loadavg: os.loadavg().map((value) => Math.round(value * 100) / 100)
      },
      fixture: {
        worktreeCount: fixture.worktreeCount,
        sessionCount: fixture.sessionCount,
        rowsByWorktree: fixtureState.rowsByWorktree,
        displayMode: fixtureState.displayMode,
        cardMode: fixtureState.cardMode,
        groupBy: fixtureState.groupBy,
        after: fixtureStateAfter
      },
      setup: {
        expansion: expansionSetup,
        measurementStart: snapshotView(measurementStart)
      },
      phases: {
        idle: {
          durationMs: idleSampled.samplingWindow.measuredDurationMs,
          processCpu: summarizeSampledPhase(idleSampled, options.idleMs),
          metrics: phaseMetrics(idleMetrics),
          snapshot: snapshotView(idleEnd)
        },
        events: {
          durationMs: eventsSampled.samplingWindow.measuredDurationMs,
          workload: eventsSampled.workloadResult,
          processCpu: summarizeSampledPhase(eventsSampled, options.eventPhaseMs),
          metrics: phaseMetrics(eventsMetrics),
          snapshot: snapshotView(eventsEnd)
        }
      },
      finalFixtureState: fixtureStateAfter
    }
  } finally {
    try {
      launchedProcesses = rootPid
        ? descendantsOf(readProcessRows(), rootPid).filter((proc) => proc.pid !== rootPid)
        : []
    } catch (error) {
      console.error('hidden session render benchmark: could not list launched processes', error)
      if (rootPid !== null) {
        forceKillProcessTree(rootPid)
      }
    }
    await app?.close().catch(() => undefined)
    await sleep(250)
    terminateProcesses(launchedProcesses)
    rmSync(userDataDir, { recursive: true, force: true })
    for (const dir of cleanupDirs) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.aggregate) {
    const aggregate = aggregateJsonl(options.aggregate)
    const text = `${JSON.stringify(aggregate, null, 2)}\n`
    if (options.output) {
      mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true })
      writeFileSync(options.output, text)
      console.log(`[hidden-session-render] wrote ${options.output}`)
    } else {
      console.log(text)
    }
    return
  }
  const mainPath = buildAppIfNeeded(options.skipBuild)
  const roundNumbers =
    options.roundNumbers ?? Array.from({ length: options.rounds }, (_, index) => index + 1)
  const rounds = []
  for (const round of roundNumbers) {
    const armOrder = round % 2 === 1 ? ['A', 'B'] : ['B', 'A']
    for (const arm of armOrder.filter((candidate) => options.arms.includes(candidate))) {
      console.log(
        `[hidden-session-render] arm=${arm} round=${round} idle=${options.idleMs}ms events=${options.eventPhaseMs}ms`
      )
      const result = await runRound({ group: arm, round, options, mainPath })
      rounds.push(result)
      if (options.resultsJsonl) {
        mkdirSync(path.dirname(path.resolve(options.resultsJsonl)), { recursive: true })
        appendFileSync(options.resultsJsonl, `${JSON.stringify(result)}\n`)
      }
      const summaryLine = {
        arm,
        round,
        hiddenRows: result.setup.measurementStart.dom.hiddenRows,
        rowListeners: result.setup.measurementStart.activeProjectionListenersByCategory.row ?? 0,
        idleCpu: result.phases.idle.processCpu.rendererMeanCpuPercent,
        idleCommits: result.phases.idle.metrics.commits,
        idleRenderedFibers: result.phases.idle.metrics.renderedFibers,
        idleClusters: result.phases.idle.metrics.commitClusters.length,
        eventsCpu: result.phases.events.processCpu.rendererMeanCpuPercent,
        eventsCommits: result.phases.events.metrics.commits,
        eventsRenderedFibers: result.phases.events.metrics.renderedFibers,
        eventsRowListenerCalls: result.phases.events.metrics.listenerCallsByCategory.row ?? 0
      }
      console.log(`[hidden-session-render] round ${JSON.stringify(summaryLine)}`)
      console.log(
        `[hidden-session-render] idle=${JSON.stringify(result.phases.idle.processCpu)} events=${JSON.stringify(result.phases.events.processCpu)}`
      )
    }
  }
  if (options.output) {
    const payload = {
      benchmark: 'tavro-hidden-session-render',
      generatedAt: new Date().toISOString(),
      options,
      commit: gitHead(ROOT),
      rounds,
      summary: summarizeRounds(rounds)
    }
    mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true })
    writeFileSync(options.output, `${JSON.stringify(payload, null, 2)}\n`)
    console.log(`[hidden-session-render] wrote ${options.output}`)
  }
}

main().catch((error) => {
  console.error(error?.stack || error)
  process.exitCode = 1
})
