import { _electron as electron } from '@stablyai/playwright-test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  CHAT_READY_MARKER,
  WINDOW_BOUNDS,
  appendToolEvent,
  cleanInheritedEnv,
  createFixtureRepo,
  currentGitStatus,
  gitHead,
  launchArgs,
  launchEnv,
  makeCompletedOnboardingProfile,
  readTranscriptLineCount,
  seedCompletedChatTranscript
} from './renderer-gpu-fixture.mjs'
import {
  attachChatInPage,
  installRendererGpuProbe,
  resolvePaneDescriptorInPage,
  setupWorkspaceInPage
} from './renderer-gpu-page.mjs'
import {
  computeCpuSeries,
  summarizeCpuSeries,
  summarizeFrameBuckets
} from './renderer-gpu-idle-report.mjs'
import {
  ROOT,
  descendantPids,
  killProcessesForProfile,
  safeRemove,
  sleep
} from './renderer-gpu-runtime.mjs'

export async function runGroupRound({ group, round, options, electronPath }) {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-renderer-gpu-idle-'))
  const isolatedHome = path.join(userDataDir, 'home')
  mkdirSync(isolatedHome, { recursive: true })
  const repoDir = createFixtureRepo()
  writeFileSync(
    path.join(userDataDir, 'orca-data.json'),
    `${JSON.stringify(makeCompletedOnboardingProfile(), null, 2)}\n`
  )
  const sessionId = `renderer-gpu-${group.id}-${round}-${Date.now()}`
  const transcriptPath = path.join(isolatedHome, 'transcript.jsonl')
  const seedInfo = seedCompletedChatTranscript({
    filePath: transcriptPath,
    sessionId,
    cwd: repoDir
  })
  const cleanEnv = cleanInheritedEnv()
  const startedAtIso = new Date().toISOString()
  const hostBefore = {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    cpuModel: os.cpus()[0]?.model ?? null,
    logicalCpus: os.cpus().length,
    loadavg: os.loadavg().map((value) => Math.round(value * 100) / 100)
  }
  let app
  let rootPid = null
  try {
    app = await electron.launch({
      executablePath: electronPath,
      args: launchArgs(ROOT),
      env: launchEnv({ cleanEnv, userDataDir, isolatedHome })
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
    if (!descriptor.ready) {
      throw new Error(`Pane descriptor not ready: ${JSON.stringify(descriptor)}`)
    }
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
    const windowStateBefore = await app.evaluate(
      ({ BrowserWindow }, { mode, bounds }) => {
        const win =
          BrowserWindow.getAllWindows().find((candidate) =>
            candidate.webContents.getURL().includes('/out/renderer/index.html')
          ) ??
          BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle() === 'Tavro') ??
          BrowserWindow.getAllWindows()[0]
        if (!win) {
          throw new Error('Main window was not found')
        }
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
        return {
          visible: win.isVisible(),
          minimized: win.isMinimized(),
          focused: win.isFocused(),
          focusable: typeof win.isFocusable === 'function' ? win.isFocusable() : null,
          bounds: win.getBounds(),
          opacity: win.getOpacity()
        }
      },
      { mode: group.windowMode, bounds: WINDOW_BOUNDS }
    )
    const processInfo = await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      const win =
        BrowserWindow.getAllWindows().find((candidate) =>
          candidate.webContents.getURL().includes('/out/renderer/index.html')
        ) ??
        BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle() === 'Tavro') ??
        BrowserWindow.getAllWindows()[0]
      const metrics = electronApp.getAppMetrics()
      return {
        electronVersion: process.versions.electron,
        chromeVersion: process.versions.chrome,
        mainPid: process.pid,
        browserPid: metrics.find((metric) => metric.type === 'Browser')?.pid ?? process.pid,
        rendererPid: win.webContents.getOSProcessId(),
        gpuPid: metrics.find((metric) => metric.type === 'GPU')?.pid ?? null,
        windows: BrowserWindow.getAllWindows().map((candidate) => ({
          title: candidate.getTitle(),
          url: candidate.webContents.getURL(),
          visible: candidate.isVisible()
        }))
      }
    })
    const pids = {
      main: processInfo.browserPid,
      renderer: processInfo.rendererPid,
      gpu: processInfo.gpuPid
    }
    await sleep(options.warmupMs)
    const probeStart = await page.evaluate(() => window.__rendererGpuProbe.resetMeasurement())
    const sampler = await app.evaluate(
      ({ app: electronApp }, { intervalMs }) => {
        const samples = []
        const read = () => {
          const metrics = electronApp.getAppMetrics()
          samples.push({
            at: Date.now(),
            processes: metrics.map((metric) => ({
              pid: metric.pid,
              type: metric.type,
              name: metric.name ?? null,
              cumulativeCPUUsage: metric.cpu?.cumulativeCPUUsage ?? null,
              percentCPUUsage: metric.cpu?.percentCPUUsage ?? null,
              idleWakeupsPerSecond: metric.cpu?.idleWakeupsPerSecond ?? null
            }))
          })
        }
        read()
        const timer = setInterval(read, intervalMs)
        globalThis.__rendererGpuSampler = {
          samples,
          stop() {
            clearInterval(timer)
            const last = samples.at(-1)
            if (!last || Date.now() - last.at >= 200) {
              read()
            }
            return samples.slice()
          }
        }
        return { startedAt: Date.now() }
      },
      { intervalMs: options.intervalMs }
    )
    const sampleStartedAt = Date.now()
    let eventTimer = null
    const events = { enabled: group.events, appended: 0, errors: 0, firstAt: null, lastAt: null }
    if (group.events) {
      const appendOne = () => {
        try {
          appendToolEvent({
            filePath: transcriptPath,
            sessionId,
            cwd: repoDir,
            eventIndex: events.appended
          })
          const now = Date.now()
          events.appended += 1
          events.firstAt ??= now
          events.lastAt = now
        } catch {
          events.errors += 1
        }
      }
      appendOne()
      eventTimer = setInterval(appendOne, options.eventIntervalMs)
    }
    await sleep(options.sampleMs)
    const sampleEndedAt = Date.now()
    if (eventTimer) {
      clearInterval(eventTimer)
      eventTimer = null
    }
    const cpuSamples = await app.evaluate(() => {
      const samplerState = globalThis.__rendererGpuSampler
      globalThis.__rendererGpuSampler = null
      return samplerState ? samplerState.stop() : []
    })
    const probeEnd = await page.evaluate(() => window.__rendererGpuProbe.snapshot())
    const fpsProbe = await app.evaluate(
      ({ BrowserWindow }, durationMs) =>
        new Promise((resolve) => {
          const win =
            BrowserWindow.getAllWindows().find((candidate) =>
              candidate.webContents.getURL().includes('/out/renderer/index.html')
            ) ??
            BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle() === 'Tavro') ??
            BrowserWindow.getAllWindows()[0]
          const startedAt = Date.now()
          const buckets = []
          let frames = 0
          const onFrame = () => {
            const elapsedMs = Date.now() - startedAt
            const bucket = Math.floor(elapsedMs / 1000)
            buckets[bucket] = (buckets[bucket] ?? 0) + 1
            frames += 1
          }
          try {
            win.webContents.beginFrameSubscription(true, onFrame)
          } catch (error) {
            resolve({ error: String(error), frames: 0, elapsedMs: 0, buckets: [], fps: 0 })
            return
          }
          setTimeout(() => {
            const elapsedMs = Date.now() - startedAt
            try {
              win.webContents.endFrameSubscription()
            } catch {}
            const bucketCount = Math.max(1, Math.floor(elapsedMs / 1000))
            const filled = Array.from({ length: bucketCount }, (_, index) => buckets[index] ?? 0)
            resolve({
              frames,
              elapsedMs,
              buckets: filled,
              fps: elapsedMs > 0 ? Math.round((frames / (elapsedMs / 1000)) * 100) / 100 : 0
            })
          }, durationMs)
        }),
      options.fpsProbeMs
    )
    const windowStateAfter = await app.evaluate(({ BrowserWindow }) => {
      const win =
        BrowserWindow.getAllWindows().find((candidate) =>
          candidate.webContents.getURL().includes('/out/renderer/index.html')
        ) ??
        BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle() === 'Tavro') ??
        BrowserWindow.getAllWindows()[0]
      return {
        visible: win.isVisible(),
        minimized: win.isMinimized(),
        focused: win.isFocused(),
        bounds: win.getBounds(),
        opacity: win.getOpacity()
      }
    })
    const cpuSeries = computeCpuSeries(cpuSamples, pids)
    const cpuSummary = summarizeCpuSeries(cpuSeries)
    const metrics = {
      commits: probeEnd.counters.commits - probeStart.counters.commits,
      renderedFibers: probeEnd.counters.renderedFibers - probeStart.counters.renderedFibers,
      domMutations: {
        total: probeEnd.counters.domMutations.total - probeStart.counters.domMutations.total,
        childList:
          probeEnd.counters.domMutations.childList - probeStart.counters.domMutations.childList,
        attributes:
          probeEnd.counters.domMutations.attributes - probeStart.counters.domMutations.attributes,
        characterData:
          probeEnd.counters.domMutations.characterData -
          probeStart.counters.domMutations.characterData
      },
      longTasks: {
        count: probeEnd.counters.longTasks.count - probeStart.counters.longTasks.count,
        totalMs:
          Math.round(
            (probeEnd.counters.longTasks.totalMs - probeStart.counters.longTasks.totalMs) * 100
          ) / 100
      }
    }
    const eventElapsedMs = events.appended > 0 ? events.lastAt - sampleStartedAt : 0
    const fpsSummary = {
      ...summarizeFrameBuckets(fpsProbe.buckets),
      fps: fpsProbe.fps,
      framesReported: fpsProbe.frames,
      elapsedMs: fpsProbe.elapsedMs,
      error: fpsProbe.error ?? null
    }
    if (fpsProbe.fps > 0) {
      fpsSummary.meanFps = fpsProbe.fps
    }
    return {
      benchmark: 'tavro-renderer-gpu-idle',
      group: group.id,
      groupLabel: group.label,
      round,
      startedAt: startedAtIso,
      commit: gitHead(ROOT),
      dirty: currentGitStatus(ROOT).length > 0,
      host: {
        ...hostBefore,
        loadavgAfter: os.loadavg().map((value) => Math.round(value * 100) / 100),
        electron: processInfo.electronVersion,
        chrome: processInfo.chromeVersion
      },
      fixture: {
        repoPath: repoDir,
        sessionId,
        transcriptPath,
        initialTranscriptRecords: seedInfo.records,
        finalTranscriptRecords: readTranscriptLineCount(transcriptPath),
        windowMode: group.windowMode,
        windowBounds: WINDOW_BOUNDS
      },
      processPids: pids,
      processInventory: processInfo,
      setup: {
        workspace: {
          repoId: workspace.repoId,
          worktreeId: workspace.worktreeId,
          tabId: workspace.tabId
        },
        descriptor,
        windowStateBefore,
        probeStart
      },
      phases: {
        sample: {
          requestedDurationMs: options.sampleMs,
          durationMs: sampleEndedAt - sampleStartedAt,
          samplerStartedAt: new Date(sampler.startedAt).toISOString(),
          cpu: cpuSummary,
          cpuSeries,
          cpuSampleCount: cpuSamples.length,
          fps: fpsSummary,
          events: {
            enabled: group.events,
            intervalMs: group.events ? options.eventIntervalMs : null,
            appended: events.appended,
            errors: events.errors,
            ratePerSecond:
              events.appended > 1 && eventElapsedMs > 0
                ? Math.round(((events.appended - 1) / (eventElapsedMs / 1000)) * 100) / 100
                : 0,
            firstAt: events.firstAt ? new Date(events.firstAt).toISOString() : null,
            lastAt: events.lastAt ? new Date(events.lastAt).toISOString() : null
          },
          metrics,
          snapshot: probeEnd
        }
      },
      windowStateAfter,
      finalProbe: await page.evaluate(() => window.__rendererGpuProbe.snapshot()).catch(() => null)
    }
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
