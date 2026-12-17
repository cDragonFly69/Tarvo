#!/usr/bin/env node
// Idle memory breakdown for an isolated Electron build: launches a fixture workspace + chat,
// samples phys_footprint per process role, and verifies the focused/idle memory settings.
import { _electron as electron } from '@stablyai/playwright-test'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  CHAT_READY_MARKER,
  WINDOW_BOUNDS,
  cleanInheritedEnv,
  createFixtureRepo,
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
const UNIT_BYTES = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }

function parseArgs(argv) {
  const options = {
    root: ROOT,
    warmupMs: 15_000,
    samples: 3,
    sampleIntervalMs: 2_000,
    output: null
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
    if (arg === '--root') {
      options.root = path.resolve(readValue())
    } else if (arg === '--warmup-ms') {
      options.warmupMs = Number(readValue())
    } else if (arg === '--samples') {
      options.samples = Number(readValue())
    } else if (arg === '--sample-interval-ms') {
      options.sampleIntervalMs = Number(readValue())
    } else if (arg === '--output') {
      options.output = path.resolve(readValue())
    } else if (arg === '--help') {
      console.log(
        'Usage: node config/scripts/performance/renderer-gpu-idle/run-idle-memory-benchmark.mjs [--root dir] [--warmup-ms n] [--samples n] [--sample-interval-ms n] [--output path]'
      )
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return options
}

/** phys_footprint for every pid, as Activity Monitor reports it. */
function readFootprintBytes() {
  const stdout = execFileSync('/usr/bin/top', ['-l', '1', '-stats', 'pid,mem'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, LC_ALL: 'C', LANG: 'C' }
  })
  const footprints = new Map()
  let inTable = false
  for (const line of stdout.split('\n')) {
    if (!inTable) {
      inTable = /^\s*PID\s+MEM\s*$/.test(line)
      continue
    }
    const match = /^\s*(\d+)\s+([\d.]+)([BKMGT])[+-]?\s*$/.exec(line)
    if (match) {
      footprints.set(
        Number.parseInt(match[1], 10),
        Math.round(Number.parseFloat(match[2]) * UNIT_BYTES[match[3]])
      )
    }
  }
  return footprints
}

function childNames(rootPid) {
  try {
    const stdout = execFileSync('ps', ['-eo', 'pid=,ppid=,ucomm='], {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' }
    })
    const names = new Map()
    for (const line of stdout.split('\n')) {
      const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
      if (match && Number(match[2]) === rootPid) {
        names.set(Number(match[1]), match[3])
      }
    }
    return names
  } catch {
    return new Map()
  }
}

function summarize(values) {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
  return Math.round(median)
}

function bytesToMb(bytes) {
  return bytes === null || bytes === undefined ? null : Math.round((bytes / 1024 ** 2) * 10) / 10
}

function roleBuckets(metrics, footprints, mainPid, childNameByPid) {
  const buckets = {
    main: [],
    renderer: [],
    gpu: [],
    backgroundServices: [],
    rustEngines: []
  }
  const electronPids = new Set()
  for (const metric of metrics) {
    electronPids.add(metric.pid)
    const memory = footprints.get(metric.pid)
    if (memory === undefined) {
      continue
    }
    const type = String(metric.type ?? '').toLowerCase()
    if (type === 'browser') {
      buckets.main.push(memory)
    } else if (type === 'renderer' || type === 'tab') {
      buckets.renderer.push(memory)
    } else if (type === 'gpu') {
      buckets.gpu.push(memory)
    } else {
      buckets.backgroundServices.push(memory)
    }
  }
  for (const [pid, name] of childNameByPid) {
    if (electronPids.has(pid) || name.toLowerCase() !== 'tavro-rust') {
      continue
    }
    const memory = footprints.get(pid)
    if (memory !== undefined) {
      buckets.rustEngines.push(memory)
    }
  }
  if (!buckets.main.length) {
    const memory = footprints.get(mainPid)
    if (memory !== undefined) {
      buckets.main.push(memory)
    }
  }
  return Object.fromEntries(Object.entries(buckets).map(([key, values]) => [key, values]))
}

function sumRole(values) {
  return values.reduce((sum, value) => sum + value, 0)
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const electronPath = require('electron')
  if (typeof electronPath !== 'string') {
    throw new Error('electron executable path was not resolved')
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-idle-memory-'))
  const isolatedHome = path.join(userDataDir, 'home')
  mkdirSync(isolatedHome, { recursive: true })
  const repoDir = createFixtureRepo()
  writeFileSync(
    path.join(userDataDir, 'orca-data.json'),
    `${JSON.stringify(makeCompletedOnboardingProfile(), null, 2)}\n`
  )
  const sessionId = `idle-memory-${Date.now()}`
  const transcriptPath = path.join(isolatedHome, 'transcript.jsonl')
  seedCompletedChatTranscript({ filePath: transcriptPath, sessionId, cwd: repoDir })
  let app
  let rootPid = null
  try {
    app = await electron.launch({
      executablePath: electronPath,
      args: launchArgs(options.root),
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
        const state = window.__store?.getState()
        const manager = window.__paneManagers?.get(tabId)
        const active = manager?.getActivePane?.() ?? manager?.getPanes?.()[0]
        return Boolean(
          active?.leafId &&
          state?.terminalLayoutsByTabId?.[tabId]?.ptyIdsByLeafId?.[active.leafId] !== undefined
        )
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
    const pids = await app.evaluate(({ BrowserWindow }, bounds) => {
      const win =
        BrowserWindow.getAllWindows().find((candidate) =>
          candidate.webContents.getURL().includes('/out/renderer/index.html')
        ) ??
        BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle() === 'Tavro') ??
        BrowserWindow.getAllWindows()[0]
      win.setBounds(bounds)
      win.setOpacity(0.01)
      win.setHasShadow(false)
      try {
        win.setFocusable(false)
      } catch {}
      try {
        win.setIgnoreMouseEvents(true)
      } catch {}
      win.showInactive()
      return { mainPid: process.pid }
    }, WINDOW_BOUNDS)
    await sleep(options.warmupMs)
    const samples = []
    for (let index = 0; index < options.samples; index += 1) {
      if (index > 0) {
        await sleep(options.sampleIntervalMs)
      }
      const info = await app.evaluate(({ app: electronApp }) => ({
        metrics: electronApp.getAppMetrics().map((metric) => ({
          pid: metric.pid,
          type: metric.type,
          serviceName: metric.serviceName ?? null,
          name: metric.name ?? null
        })),
        memoryUsage: process.memoryUsage()
      }))
      const footprints = readFootprintBytes()
      const roles = roleBuckets(
        info.metrics,
        footprints,
        pids.mainPid,
        childNames(app.process().pid)
      )
      samples.push({
        at: new Date().toISOString(),
        roles: Object.fromEntries(
          Object.entries(roles).map(([role, values]) => [role, bytesToMb(sumRole(values))])
        ),
        processes: info.metrics.map((metric) => ({
          ...metric,
          footprintMb: bytesToMb(footprints.get(metric.pid))
        })),
        mainHeapUsedMb: bytesToMb(info.memoryUsage.heapUsed),
        mainHeapTotalMb: bytesToMb(info.memoryUsage.heapTotal)
      })
    }
    const rendererProbe = await page.evaluate(() => ({
      windowInactive: document.documentElement.hasAttribute('data-window-inactive'),
      runningAnimations: document
        .getAnimations({ subtree: true })
        .filter((animation) => animation.playState === 'running').length,
      visibilityState: document.visibilityState
    }))
    const roles = {}
    for (const role of ['main', 'renderer', 'gpu', 'backgroundServices', 'rustEngines']) {
      roles[role] = summarize(
        samples.map((sample) => sample.roles[role]).filter((value) => value !== null)
      )
    }
    const result = {
      benchmark: 'tavro-idle-memory',
      root: options.root,
      generatedAt: new Date().toISOString(),
      host: {
        platform: process.platform,
        arch: process.arch,
        cpus: os.cpus().length,
        loadavg: os.loadavg().map((value) => Math.round(value * 100) / 100)
      },
      build: (() => {
        try {
          return JSON.parse(readFileSync(path.join(options.root, 'out', 'package.json'), 'utf8'))
        } catch {
          return null
        }
      })(),
      rendererProbe,
      samples,
      medianFootprintMb: roles
    }
    if (options.output) {
      mkdirSync(path.dirname(options.output), { recursive: true })
      writeFileSync(options.output, `${JSON.stringify(result, null, 2)}\n`)
    }
    console.log(
      JSON.stringify({ root: result.root, medianFootprintMb: roles, rendererProbe }, null, 2)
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
  console.error(error)
  process.exit(1)
})
