#!/usr/bin/env node
/**
 * Tavro time-to-type startup benchmark.
 *
 * Launches the app repeatedly against one deterministic profile shape (one git
 * workspace, N restored local terminal tabs by default), parses structured
 * `TAVRO_STARTUP_DIAGNOSTICS=1` milestones, and reports the three user-facing
 * startup phases plus their sub-phases:
 *   window_ready_to_show / session_restored / composer_time_to_type.
 *
 * Usage:
 *   node tests/tools/benchmarks/startup-time-to-type-bench.mjs --label before
 *     [--rounds 5] [--tabs 8] [--profile shared|fresh] [--app <Tavro.app>]
 *     [--out <file.json>] [--timeout-ms 60000] [--linger-ms 250]
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { writePersistedStateFixture } from './startup-bench-state-fixture.mjs'

const scriptDir = import.meta.dirname
const repoRoot = resolve(scriptDir, '..', '..', '..')
const require = createRequire(import.meta.url)

function parseArgs(argv) {
  const args = {
    label: 'run',
    rounds: 5,
    tabs: 8,
    stateProfile: 'restored-local-tabs',
    profileMode: 'shared',
    app: null,
    out: null,
    timeoutMs: 60_000,
    lingerMs: 250
  }
  for (let i = 2; i < argv.length; i++) {
    const next = () => argv[++i]
    switch (argv[i]) {
      case '--label':
        args.label = next()
        break
      case '--rounds':
        args.rounds = Number(next())
        break
      case '--tabs':
        args.tabs = Number(next())
        break
      case '--state-profile':
        args.stateProfile = next()
        break
      case '--profile':
        args.profileMode = next()
        break
      case '--app':
        args.app = resolve(next())
        break
      case '--out':
        args.out = resolve(next())
        break
      case '--timeout-ms':
        args.timeoutMs = Number(next())
        break
      case '--linger-ms':
        args.lingerMs = Number(next())
        break
      default:
        throw new Error(`Unknown argument: ${argv[i]}`)
    }
  }
  if (!['shared', 'fresh'].includes(args.profileMode)) {
    throw new Error(`Unknown profile mode: ${args.profileMode}`)
  }
  return args
}

function createProfileRoot() {
  const root = mkdtempSync(join(os.tmpdir(), 'tavro-time-to-type-'))
  const userData = join(root, 'user-data')
  const home = join(root, 'home')
  const tmp = join(root, 'tmp')
  for (const dir of [
    root,
    userData,
    home,
    tmp,
    join(home, '.config'),
    join(home, '.cache'),
    join(home, '.local', 'share'),
    join(home, '.local', 'state')
  ]) {
    mkdirSync(dir, { recursive: true })
  }
  return { root, userData, home, tmp }
}

function seedProfile(profile, { stateProfile, tabs }) {
  return writePersistedStateFixture(profile.userData, {
    stateProfile,
    sessionTabs: tabs,
    githubRepos: 0,
    sshUnreachableTargets: 0
  })
}

async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

function launchCommand(appPath) {
  if (appPath) {
    return {
      command: join(appPath, 'Contents', 'MacOS', 'Tavro'),
      args: []
    }
  }
  if (!existsSync(join(repoRoot, 'out', 'main', 'index.js'))) {
    throw new Error('out/main/index.js missing — run the electron-vite build first')
  }
  return { command: require('electron'), args: [repoRoot] }
}

function launchEnv(profile) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (key.startsWith('TAVRO_') || key.startsWith('ELECTRON_')) {
      delete env[key]
    }
  }
  Object.assign(env, {
    HOME: profile.home,
    TMPDIR: profile.tmp,
    XDG_CONFIG_HOME: join(profile.home, '.config'),
    XDG_CACHE_HOME: join(profile.home, '.cache'),
    XDG_DATA_HOME: join(profile.home, '.local', 'share'),
    XDG_STATE_HOME: join(profile.home, '.local', 'state'),
    TAVRO_E2E_HOME_DIR: profile.home,
    TAVRO_E2E_USER_DATA_DIR: profile.userData,
    TAVRO_USER_DATA_PATH: profile.userData,
    TAVRO_BACKGROUND_LAUNCH: '1',
    TAVRO_E2E_HEADLESS: '1',
    TAVRO_E2E_RUNTIME_WS_PORT: '0',
    TAVRO_STARTUP_DIAGNOSTICS: '1',
    PATH: `/usr/bin:/bin:/usr/sbin:/sbin:${process.env.PATH ?? ''}`
  })
  return env
}

function psRows() {
  try {
    const out = spawnSync('/bin/ps', ['-axo', 'pid=,ppid=,command='], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024
    }).stdout
    return out
      .split('\n')
      .map((line) => line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/))
      .filter(Boolean)
      .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }))
  } catch {
    return []
  }
}

function cleanupProfileProcesses(root) {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    const rows = psRows().filter((row) => row.command.includes(root))
    if (rows.length === 0) {
      return
    }
    for (const row of rows) {
      try {
        process.kill(row.pid, signal)
      } catch {
        // already gone
      }
    }
    spawnSync('/bin/sleep', ['0.25'])
  }
}

function removeProfileRoot(root) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      rmSync(root, { recursive: true, force: true })
      return
    } catch {
      spawnSync('/bin/sleep', ['0.25'])
    }
  }
}

function parseStartupLine(line) {
  const match = /^\[startup\] (\S+)(.*)$/.exec(line)
  if (!match) {
    return null
  }
  const details = {}
  const detailText = match[2].trim()
  if (detailText) {
    for (const pair of detailText.match(/(\S+?)=("[^"]*"|\S+)/g) ?? []) {
      const eq = pair.indexOf('=')
      const key = pair.slice(0, eq)
      let value = pair.slice(eq + 1)
      try {
        value = JSON.parse(value)
      } catch {
        // keep raw string
      }
      details[key] = value
    }
  }
  return { event: match[1], details }
}

async function connectCdp(port) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      const targets = await response.json()
      const page = targets.find((target) => target.type === 'page')
      if (page?.webSocketDebuggerUrl) {
        return page.webSocketDebuggerUrl
      }
    } catch {
      // devtools endpoint not ready yet
    }
    await sleep(20)
  }
  return null
}

async function gracefulQuit(port, childExit) {
  const wsUrl = await connectCdp(port)
  if (!wsUrl) {
    return 'no-cdp'
  }
  try {
    const ws = new WebSocket(wsUrl)
    await new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', resolveOpen, { once: true })
      ws.addEventListener('error', () => rejectOpen(new Error('CDP connect failed')), {
        once: true
      })
    })
    ws.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: 'setTimeout(() => { void window.api.app.quit(); }, 0); true',
          returnByValue: true
        }
      })
    )
    await Promise.race([childExit, sleep(1_500)])
    ws.close()
    return childExitSettled(childExit) ? 'quit' : 'candidate-timeout'
  } catch {
    return 'cdp-error'
  }
}

function childExitSettled(promise) {
  let settled = false
  void promise.then(() => {
    settled = true
  })
  return settled
}

function runRound({ command, baseArgs, env, port, timeoutMs, lingerMs, killPort }) {
  return new Promise((resolveRound) => {
    const args = [
      ...baseArgs,
      `--user-data-dir=${env.TAVRO_E2E_USER_DATA_DIR}`,
      '--use-mock-keychain',
      `--remote-debugging-port=${port}`,
      '--window-size=1440,900'
    ]
    const startedAt = process.hrtime.bigint()
    const child = spawn(command, args, {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: process.platform !== 'win32'
    })
    const events = []
    let buffer = ''
    let finished = false
    let exitResolved = false
    const exitPromise = new Promise((resolveExit) => {
      child.once('exit', (code, signal) => {
        exitResolved = true
        resolveExit({
          code,
          signal,
          atMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6)
        })
      })
    })
    const killTree = () => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        try {
          child.kill('SIGKILL')
        } catch {
          // already gone
        }
      }
    }
    const timer = setTimeout(() => finish('timeout'), timeoutMs)
    const handleLine = (line) => {
      const parsed = parseStartupLine(line)
      if (!parsed) {
        return
      }
      const harnessMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e4) / 10
      events.push({ ...parsed, harnessMs })
      if (parsed.event === 'startup-time-to-type') {
        finish('ok')
      }
    }
    const finish = (outcome) => {
      if (finished) {
        return
      }
      finished = true
      clearTimeout(timer)
      setTimeout(async () => {
        let quit = 'not-needed'
        if (!exitResolved) {
          quit = await gracefulQuit(port, exitPromise)
        }
        let exitInfo = exitResolved ? await exitPromise : null
        if (!exitInfo) {
          killTree()
          exitInfo = await Promise.race([exitPromise, sleep(1500).then(() => null)])
        }
        if (!exitInfo) {
          killTree()
        }
        child.stderr.destroy()
        child.unref?.()
        if (killPort) {
          cleanupProfileProcesses(env.TAVRO_E2E_USER_DATA_DIR.split('/').slice(0, -1).join('/'))
        }
        resolveRound({ outcome, quit, exit: exitInfo, events })
      }, lingerMs)
    }
    child.stderr.setEncoding('utf-8')
    child.stderr.on('data', (chunk) => {
      buffer += chunk
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        handleLine(buffer.slice(0, newline).trimEnd())
        buffer = buffer.slice(newline + 1)
        newline = buffer.indexOf('\n')
      }
    })
    child.on('error', () => finish('spawn-error'))
    child.on('exit', () => finish('early-exit'))
  })
}

function eventWithT(events, name) {
  return events.find((entry) => entry.event === name && typeof entry.details?.t === 'number')
}

function eventT(events, name) {
  return eventWithT(events, name)?.details.t ?? null
}

function eventDetailNumber(events, name, key) {
  const value = events.find((entry) => entry.event === name)?.details?.[key]
  return typeof value === 'number' ? value : null
}

function maxEventDetail(events, name, key) {
  let max = null
  for (const entry of events) {
    if (entry.event !== name) {
      continue
    }
    const value = entry.details?.[key]
    if (typeof value === 'number' && (max === null || value > max)) {
      max = value
    }
  }
  return max
}

function delta(a, b) {
  return a !== null && b !== null ? b - a : null
}

function summarizeRound(events) {
  const windowReady = eventT(events, 'window_ready_to_show') ?? eventT(events, 'ready-to-show')
  const sessionRestored =
    eventT(events, 'session_restored') ?? eventT(events, 'renderer-session_restored')
  const composerTimeToType =
    eventT(events, 'composer_time_to_type') ?? eventT(events, 'renderer-composer_time_to_type')
  const phases = {
    appReadyMs: eventT(events, 'app-ready'),
    storeLoadedMs: eventT(events, 'store-loaded'),
    servicesInitializedMs: eventT(events, 'services-initialized'),
    windowCreatedMs: eventT(events, 'window-created'),
    loadStartMs: eventT(events, 'load-start'),
    windowReadyToShowMs: windowReady,
    didFinishLoadMs: eventT(events, 'did-finish-load'),
    hydrationDoneMs: eventT(events, 'renderer-startup-hydration-done'),
    sessionRestoredMs: sessionRestored,
    composerTimeToTypeMs: composerTimeToType,
    daemonInitStartMs: eventT(events, 'daemon-init-start'),
    daemonEnsureRunningMs: eventDetailNumber(events, 'daemon-ensure-running-done', 'durationMs'),
    daemonPruneHostsMs: eventDetailNumber(events, 'daemon-prune-hosts-done', 'durationMs'),
    daemonLeaseMs: eventDetailNumber(events, 'daemon-lease-done', 'durationMs'),
    daemonLegacyDiscoveryMs: eventDetailNumber(
      events,
      'daemon-legacy-discovery-done',
      'durationMs'
    ),
    daemonInitDoneMs: eventT(events, 'daemon-init-done'),
    pluginSystemInitDurationMs: eventDetailNumber(
      events,
      'plugin-system-initialized',
      'durationMs'
    ),
    maxEventLoopStallMs: maxEventDetail(events, 'event-loop-stall', 'maxGapMs'),
    windowCreatedToReadyMs: delta(eventT(events, 'window-created'), windowReady),
    readyToHydrationMs: delta(windowReady, eventT(events, 'renderer-startup-hydration-done')),
    hydrationToSessionMs: delta(eventT(events, 'renderer-startup-hydration-done'), sessionRestored),
    sessionToComposerMs: delta(sessionRestored, composerTimeToType),
    readyToComposerMs: delta(windowReady, composerTimeToType),
    prepareTerminalRestorationMs: eventDetailNumber(
      events,
      'renderer-prepare-terminal-startup-restoration-done',
      'durationMs'
    ),
    reconnectTerminalsMs: eventDetailNumber(
      events,
      'renderer-reconnect-terminals-done',
      'durationMs'
    ),
    rendererChainMs: eventDetailNumber(events, 'renderer-startup-hydration-done', 'durationMs')
  }
  const longTasks = events.find((entry) => entry.event === 'renderer-startup-long-tasks')?.details
  return {
    phases,
    canonical: {
      window_ready_to_show: windowReady,
      session_restored: sessionRestored,
      composer_time_to_type: composerTimeToType
    },
    longTasks: longTasks ?? null
  }
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) {
    return null
  }
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)
  return sorted.at(Math.max(0, index)) ?? null
}

function aggregate(roundSummaries) {
  const keys = Object.keys(roundSummaries[0]?.phases ?? {})
  const stats = {}
  for (const key of keys) {
    const values = roundSummaries
      .map((summary) => summary.phases[key])
      .filter((value) => typeof value === 'number')
      .sort((a, b) => a - b)
    if (values.length === 0) {
      continue
    }
    stats[key] = {
      min: values.at(0),
      median: percentile(values, 0.5),
      p95: percentile(values, 0.95),
      max: values.at(-1)
    }
  }
  return stats
}

async function main() {
  const args = parseArgs(process.argv)
  const { command, args: baseArgs } = launchCommand(args.app)
  const sharedProfile = args.profileMode === 'shared' ? createProfileRoot() : null
  if (sharedProfile) {
    seedProfile(sharedProfile, args)
  }
  const rounds = []
  try {
    for (let index = 0; index < args.rounds; index++) {
      const profile = sharedProfile ?? createProfileRoot()
      if (!sharedProfile) {
        seedProfile(profile, args)
      }
      const port = await freePort()
      process.stdout.write(
        `[time-to-type] round ${index + 1}/${args.rounds} profile=${args.profileMode}${index === 0 ? ' cold' : ' warm'}… `
      )
      const result = await runRound({
        command,
        baseArgs,
        env: launchEnv(profile),
        port,
        timeoutMs: args.timeoutMs,
        lingerMs: args.lingerMs,
        killPort: !sharedProfile || index === args.rounds - 1
      })
      const summary = summarizeRound(result.events)
      rounds.push({
        round: index + 1,
        thermal: index === 0 ? 'cold' : 'warm',
        outcome: result.outcome,
        quit: result.quit,
        exit: result.exit,
        ...summary,
        events: result.events
      })
      const c = summary.canonical
      console.log(
        `window=${c.window_ready_to_show ?? 'n/a'}ms session=${c.session_restored ?? 'n/a'}ms composer=${c.composer_time_to_type ?? 'n/a'}ms`
      )
      if (!sharedProfile) {
        cleanupProfileProcesses(profile.root)
        removeProfileRoot(profile.root)
      }
      await sleep(600)
    }
  } finally {
    if (sharedProfile) {
      cleanupProfileProcesses(sharedProfile.root)
      removeProfileRoot(sharedProfile.root)
    }
  }
  const output = {
    label: args.label,
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus()[0]?.model ?? null,
    config: {
      profileMode: args.profileMode,
      stateProfile: args.stateProfile,
      workspaces: 1,
      restoredTabs: args.tabs
    },
    app: args.app ?? 'dev-electron-out',
    rounds,
    aggregate: aggregate(rounds)
  }
  const outPath =
    args.out ??
    join(
      scriptDir,
      'results',
      `time-to-type-${args.label}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    )
  mkdirSync(join(outPath, '..'), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`)
  console.log('\n[time-to-type] phase stats (ms):')
  for (const [key, stats] of Object.entries(output.aggregate)) {
    console.log(
      `  ${key}: min=${stats.min} median=${stats.median} p95=${stats.p95} max=${stats.max}`
    )
  }
  console.log(`[time-to-type] results written to ${outPath}`)
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  }
)
