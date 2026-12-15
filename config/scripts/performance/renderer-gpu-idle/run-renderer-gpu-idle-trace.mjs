#!/usr/bin/env node
// Separate Electron performance/CDP trace run for the renderer/GPU idle investigation.
import { _electron as electron } from '@stablyai/playwright-test'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  CHAT_READY_MARKER,
  WINDOW_BOUNDS,
  cleanInheritedEnv,
  createFixtureRepo,
  gitHead,
  groupById,
  launchArgs,
  launchEnv,
  makeCompletedOnboardingProfile,
  seedCompletedChatTranscript
} from './renderer-gpu-fixture.mjs'
import {
  attachChatInPage,
  installRendererGpuProbe,
  resolvePaneDescriptorInPage,
  setupWorkspaceInPage
} from './renderer-gpu-page.mjs'
import {
  ROOT,
  descendantPids,
  killProcessesForProfile,
  safeRemove,
  sleep
} from './renderer-gpu-runtime.mjs'

const require = createRequire(import.meta.url)
const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink',
  'cc',
  'gpu',
  'animations',
  'skia',
  'toplevel',
  'v8.execute',
  'disabled-by-default-v8.cpu_profiler'
].join(',')

function parseArgs(argv) {
  const options = {
    group: 'visible-idle',
    warmupMs: 15_000,
    traceMs: 8_000,
    profileMs: 8_000,
    keepRaw: false,
    outputDir: path.join(
      ROOT,
      'docs',
      'reports',
      'assets',
      '2026-12-15-perf-renderer-gpu-idle-spin',
      'trace'
    ),
    skipBuild: false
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
    if (arg === '--group') {
      options.group = readValue()
    } else if (arg === '--warmup-ms') {
      options.warmupMs = Number(readValue())
    } else if (arg === '--trace-ms') {
      options.traceMs = Number(readValue())
    } else if (arg === '--profile-ms') {
      options.profileMs = Number(readValue())
    } else if (arg === '--keep-raw') {
      options.keepRaw = true
    } else if (arg === '--output-dir') {
      options.outputDir = path.resolve(readValue())
    } else if (arg === '--skip-build') {
      options.skipBuild = true
    } else if (arg === '--help') {
      console.log(
        'Usage: node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-trace.mjs [--group visible-idle|hidden-idle|visible-events] [--warmup-ms 15000] [--trace-ms 8000] [--profile-ms 8000] [--output-dir dir] [--keep-raw] [--skip-build]'
      )
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return options
}

class BrowserCdpClient {
  constructor(url) {
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    this.ws = new WebSocket(url)
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', (event) =>
        reject(new Error(`CDP socket error: ${event.message ?? 'unknown'}`))
      )
    })
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (typeof message.id === 'number') {
        const pending = this.pending.get(message.id)
        if (!pending) {
          return
        }
        this.pending.delete(message.id)
        if (message.error) {
          pending.reject(
            new Error(
              `${pending.method}: ${message.error.message ?? JSON.stringify(message.error)}`
            )
          )
        } else {
          pending.resolve(message.result)
        }
        return
      }
      for (const listener of this.listeners.get(message.method) ?? []) {
        listener(message.params)
      }
    })
  }
  send(method, params = {}) {
    const id = this.nextId
    this.nextId += 1
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  on(method, listener) {
    const list = this.listeners.get(method) ?? []
    list.push(listener)
    this.listeners.set(method, list)
  }
  close() {
    try {
      this.ws.close()
    } catch {}
  }
}

function waitForBrowserEndpoint(userDataDir, timeoutMs = 20_000) {
  const file = path.join(userDataDir, 'DevToolsActivePort')
  const startedAt = Date.now()
  return new Promise((resolve, reject) => {
    const poll = () => {
      try {
        const [port, browserPath] = readFileSync(file, 'utf8').trim().split('\n')
        if (port && browserPath) {
          resolve(`ws://127.0.0.1:${port}${browserPath}`)
          return
        }
      } catch {}
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`DevToolsActivePort was not ready within ${timeoutMs}ms`))
        return
      }
      setTimeout(poll, 100)
    }
    poll()
  })
}

async function recordBrowserTrace({ userDataDir, durationMs }) {
  const endpoint = await waitForBrowserEndpoint(userDataDir)
  const client = new BrowserCdpClient(endpoint)
  await client.opened
  const events = []
  let startedAt = 0
  client.on('Tracing.dataCollected', (params) => {
    if (Array.isArray(params.value)) {
      for (const event of params.value) {
        events.push(event)
      }
    }
  })
  const completed = new Promise((resolve) => {
    client.on('Tracing.tracingComplete', () => resolve())
  })
  await client.send('Tracing.start', {
    categories: TRACE_CATEGORIES,
    options: 'record-as-much-as-possible',
    transferMode: 'ReportEvents'
  })
  startedAt = Date.now()
  await sleep(durationMs)
  const endedAt = Date.now()
  await client.send('Tracing.end')
  await Promise.race([completed, sleep(15_000)])
  client.close()
  return { events, durationMs: endedAt - startedAt, endpoint }
}

function summarizeCpuProfile(profile) {
  const nodes = new Map((profile.nodes ?? []).map((node) => [node.id, node]))
  const selfTimeByNode = new Map()
  const samples = profile.samples ?? []
  const deltas = profile.timeDeltas ?? []
  for (let index = 0; index < samples.length; index += 1) {
    const id = samples[index]
    const delta = deltas[index] ?? 0
    selfTimeByNode.set(id, (selfTimeByNode.get(id) ?? 0) + delta)
  }
  const byFunction = new Map()
  let totalMicros = 0
  for (const [id, micros] of selfTimeByNode) {
    totalMicros += micros
    const frame = nodes.get(id)?.callFrame
    const key = `${frame?.functionName || '(anonymous)'} @ ${frame?.url || '(native)'}:${(frame?.lineNumber ?? -1) + 1}`
    const current = byFunction.get(key) ?? { key, selfMs: 0, samples: 0 }
    current.selfMs += micros / 1000
    current.samples += 1
    byFunction.set(key, current)
  }
  return {
    totalMs: Math.round((totalMicros / 1000) * 100) / 100,
    topFunctions: [...byFunction.values()]
      .sort((left, right) => right.selfMs - left.selfMs)
      .slice(0, 40)
      .map((entry) => ({
        ...entry,
        selfMs: Math.round(entry.selfMs * 100) / 100,
        selfPercent:
          totalMicros > 0 ? Math.round((entry.selfMs * 1000 * 100) / totalMicros) / 100 : 0
      }))
  }
}

function summarizeTraceEvents(events, durationMs) {
  const byName = new Map()
  let minTs = Infinity
  let maxTs = -Infinity
  for (const event of events) {
    const name = event.name ?? '(unnamed)'
    const duration = typeof event.dur === 'number' ? event.dur / 1000 : 0
    const current = byName.get(name) ?? { count: 0, totalMs: 0, maxMs: 0, pid: null }
    current.count += 1
    current.totalMs += duration
    current.maxMs = Math.max(current.maxMs, duration)
    if (current.pid === null && event.pid !== undefined) {
      current.pid = event.pid
    }
    byName.set(name, current)
    if (typeof event.ts === 'number') {
      minTs = Math.min(minTs, event.ts)
      maxTs = Math.max(maxTs, event.ts)
    }
  }
  const interesting = [
    'DrawFrame',
    'BeginFrame',
    'BeginMainFrame',
    'Commit',
    'CompositeLayers',
    'Paint',
    'UpdateLayerTree',
    'Animation',
    'RequestAnimationFrame',
    'FireAnimationFrame',
    'CompositeAnimation',
    'ScheduleAnimation',
    'RunningAnimation',
    'Animation.update',
    'GpuSwaps',
    'SwapBuffers',
    'PipelineReporter',
    'Display::DrawAndSwap',
    'GraphicsLayer::Paint',
    'UpdateAnimations',
    'Activity',
    'TimerFire',
    'TimerInstall',
    'FunctionCall',
    'EvaluateScript',
    'RunMicrotasks',
    'MajorGC',
    'MinorGC',
    'GPUTask'
  ]
  return {
    durationMs,
    totalEvents: events.length,
    eventTimeSpanMs:
      Number.isFinite(minTs) && Number.isFinite(maxTs)
        ? Math.round((maxTs - minTs) / 10) / 100
        : null,
    topByName: [...byName.entries()]
      .sort((left, right) => right[1].count - left[1].count)
      .slice(0, 60)
      .map(([name, value]) => ({
        name,
        count: value.count,
        totalMs: Math.round(value.totalMs * 100) / 100,
        maxMs: Math.round(value.maxMs * 100) / 100
      })),
    interestingEvents: interesting
      .filter((name) => byName.has(name))
      .map((name) => {
        const value = byName.get(name)
        return {
          name,
          count: value.count,
          totalMs: Math.round(value.totalMs * 100) / 100,
          maxMs: Math.round(value.maxMs * 100) / 100,
          perSecond: Math.round((value.count / (durationMs / 1000)) * 100) / 100
        }
      })
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const group = groupById(options.group)
  if (!options.skipBuild) {
    throw new Error(
      'Trace runner expects an existing e2e build; pass --skip-build only when out/main/index.js exists'
    )
  }
  const electronPath = require('electron')
  if (typeof electronPath !== 'string') {
    throw new Error('electron executable path was not resolved')
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-renderer-gpu-idle-trace-'))
  const isolatedHome = path.join(userDataDir, 'home')
  mkdirSync(isolatedHome, { recursive: true })
  const repoDir = createFixtureRepo()
  writeFileSync(
    path.join(userDataDir, 'orca-data.json'),
    `${JSON.stringify(makeCompletedOnboardingProfile(), null, 2)}\n`
  )
  const sessionId = `renderer-gpu-trace-${group.id}-${Date.now()}`
  const transcriptPath = path.join(isolatedHome, 'transcript.jsonl')
  seedCompletedChatTranscript({ filePath: transcriptPath, sessionId, cwd: repoDir })
  let app
  let rootPid = null
  try {
    app = await electron.launch({
      executablePath: electronPath,
      args: launchArgs(ROOT),
      env: launchEnv({ cleanEnv: cleanInheritedEnv(), userDataDir, isolatedHome })
    })
    rootPid = app.process().pid
    const page = await app.firstWindow({ timeout: 120_000 })
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(() => Boolean(window.__store), null, { timeout: 30_000 })
    await page.waitForFunction(
      () => window.__store?.getState().workspaceSessionReady === true,
      null,
      { timeout: 90_000 }
    )
    await page.evaluate(installRendererGpuProbe)
    const workspace = await page.evaluate(setupWorkspaceInPage, { repoPath: repoDir })
    await page.waitForFunction(
      (tabId) => {
        const store = window.__store
        const state = store?.getState()
        const manager = window.__paneManagers?.get(tabId)
        const active = manager?.getActivePane?.() ?? manager?.getPanes?.()[0]
        const layout = state?.terminalLayoutsByTabId?.[tabId]
        return Boolean(active?.leafId && layout?.ptyIdsByLeafId?.[active.leafId] !== undefined)
      },
      workspace.tabId,
      { timeout: 30_000 }
    )
    const descriptor = await page.evaluate(resolvePaneDescriptorInPage, workspace.tabId)
    await page.evaluate(attachChatInPage, {
      descriptor,
      worktreeId: workspace.worktreeId,
      sessionId,
      transcriptPath
    })
    await page.waitForFunction(
      (marker) => {
        const root = document.querySelector('[data-native-chat-root="true"]')
        return Boolean(root && root.checkVisibility() && root.textContent?.includes(marker))
      },
      CHAT_READY_MARKER,
      { timeout: 60_000 }
    )
    const windowState = await app.evaluate(
      ({ BrowserWindow }, { mode, bounds }) => {
        const win =
          BrowserWindow.getAllWindows().find((candidate) =>
            candidate.webContents.getURL().includes('/out/renderer/index.html')
          ) ??
          BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle() === 'Tavro') ??
          BrowserWindow.getAllWindows()[0]
        win.setBounds(bounds)
        if (mode === 'visible') {
          win.setOpacity(0.01)
          win.setHasShadow(false)
          try {
            win.setFocusable(false)
          } catch {}
          try {
            win.setIgnoreMouseEvents(true)
          } catch {}
          win.showInactive()
        } else {
          win.hide()
        }
        return { visible: win.isVisible(), minimized: win.isMinimized(), bounds: win.getBounds() }
      },
      { mode: group.windowMode, bounds: WINDOW_BOUNDS }
    )
    await sleep(options.warmupMs)
    const pageSnapshot = await page.evaluate(() => window.__rendererGpuProbe.snapshot())
    const cdp = await app.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
    await cdp.send('Profiler.start')
    const tracePromise = recordBrowserTrace({
      userDataDir,
      durationMs: options.traceMs
    })
    await sleep(options.profileMs)
    const { profile } = await cdp.send('Profiler.stop')
    const trace = await tracePromise
    const afterSnapshot = await page.evaluate(() => window.__rendererGpuProbe.snapshot())
    const profileSummary = summarizeCpuProfile(profile)
    const traceSummary = summarizeTraceEvents(trace.events, trace.durationMs)
    mkdirSync(options.outputDir, { recursive: true })
    writeFileSync(
      path.join(options.outputDir, 'renderer-cpu-profile.cpuprofile'),
      `${JSON.stringify(profile)}\n`
    )
    if (options.keepRaw) {
      writeFileSync(
        path.join(options.outputDir, 'trace-events.json'),
        `${JSON.stringify({ traceEvents: trace.events })}\n`
      )
    }
    const summary = {
      benchmark: 'tavro-renderer-gpu-idle-trace',
      generatedAt: new Date().toISOString(),
      commit: gitHead(ROOT),
      group: group.id,
      groupLabel: group.label,
      options,
      windowState,
      pageBefore: pageSnapshot,
      pageAfter: afterSnapshot,
      trace: traceSummary,
      cpuProfile: profileSummary
    }
    writeFileSync(
      path.join(options.outputDir, 'trace-summary.json'),
      `${JSON.stringify(summary, null, 2)}\n`
    )
    console.log(
      JSON.stringify(
        {
          group: group.id,
          traceEvents: traceSummary.totalEvents,
          traceDurationMs: traceSummary.durationMs,
          interesting: traceSummary.interestingEvents,
          topProfile: profileSummary.topFunctions.slice(0, 12)
        },
        null,
        2
      )
    )
  } finally {
    let descendants = new Set()
    try {
      if (rootPid) {
        descendants = descendantPids(rootPid)
      }
    } catch {}
    if (app) {
      await Promise.race([app.close().catch(() => undefined), sleep(1500)])
    }
    killProcessesForProfile(userDataDir, descendants)
    if (rootPid) {
      try {
        process.kill(rootPid, 'SIGKILL')
      } catch {}
    }
    await sleep(250)
    killProcessesForProfile(userDataDir, descendants)
    await sleep(150)
    safeRemove(userDataDir)
    safeRemove(repoDir)
  }
}

main().catch((error) => {
  console.error(error?.stack || error)
  process.exitCode = 1
})
