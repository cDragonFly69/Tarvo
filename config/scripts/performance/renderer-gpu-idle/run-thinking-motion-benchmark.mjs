#!/usr/bin/env node
// Measures real Electron renderer/GPU cost of the active chat thinking line (Gemini shimmer + pulse +
// live activity + worker dots), either with animations forced on or with the normal window-inactive pause.
import { _electron as electron } from '@stablyai/playwright-test'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
import { computeCpuSeries, summarizeCpuSeries } from './renderer-gpu-idle-report.mjs'
import {
  descendantPids,
  killProcessesForProfile,
  safeRemove,
  sleep
} from './renderer-gpu-runtime.mjs'

const require = createRequire(import.meta.url)
const DEFAULT_ROOT = path.resolve(import.meta.dirname, '../../../..')

function parseArgs(argv) {
  const options = {
    root: DEFAULT_ROOT,
    mode: 'forced',
    warmupMs: 4_000,
    sampleMs: 8_000,
    fpsProbeMs: 4_000,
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
    } else if (arg === '--mode') {
      options.mode = readValue()
    } else if (arg === '--warmup-ms') {
      options.warmupMs = Number(readValue())
    } else if (arg === '--sample-ms') {
      options.sampleMs = Number(readValue())
    } else if (arg === '--fps-probe-ms') {
      options.fpsProbeMs = Number(readValue())
    } else if (arg === '--output') {
      options.output = path.resolve(readValue())
    } else if (arg === '--help') {
      console.log(
        'Usage: node config/scripts/performance/renderer-gpu-idle/run-thinking-motion-benchmark.mjs [--root dir] [--mode forced|background] [--warmup-ms n] [--sample-ms n] [--fps-probe-ms n] [--output path]'
      )
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  if (!['forced', 'background'].includes(options.mode)) {
    throw new Error('--mode must be forced or background')
  }
  return options
}

function readCss(rootPath) {
  const mainCssPath = path.join(rootPath, 'src', 'renderer', 'src', 'assets', 'main.css')
  return existsSync(mainCssPath) ? readFileSync(mainCssPath, 'utf8') : ''
}

async function installSyntheticThinkingLine(page, sparkleClass, mode) {
  await page.evaluate(
    ({ sparkleClass, mode }) => {
      document.querySelector('[data-tavro-thinking-bench]')?.remove()
      document.querySelector('[data-tavro-thinking-bench-override]')?.remove()
      if (mode === 'forced') {
        const style = document.createElement('style')
        style.setAttribute('data-tavro-thinking-bench-override', '')
        style.textContent =
          'html[data-window-inactive] *, html[data-window-inactive] *::before, html[data-window-inactive] *::after { animation-play-state: running !important; }'
        document.head.appendChild(style)
      }
      const host = document.createElement('div')
      host.setAttribute('data-tavro-thinking-bench', '')
      host.style.cssText =
        'position:fixed;left:24px;bottom:24px;z-index:2147483647;display:flex;align-items:center;gap:10px;padding:8px 10px;background:#111;color:#aaa;font:14px sans-serif;'
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 16 16')
      svg.setAttribute('width', '14')
      svg.setAttribute('height', '14')
      svg.setAttribute('fill', 'currentColor')
      svg.setAttribute('class', sparkleClass)
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute(
        'd',
        'M8 1.2c.32 3.45 1.83 4.96 5.3 5.3-3.47.34-4.98 1.85-5.3 5.3-.32-3.45-1.83-4.96-5.3-5.3 3.47-.34 4.98-1.85 5.3-5.3Z'
      )
      svg.appendChild(path)
      host.appendChild(svg)
      const shimmer = document.createElement('span')
      shimmer.setAttribute('data-task-working-shimmer', '')
      shimmer.textContent = 'Thinking'
      host.appendChild(shimmer)
      const live = document.createElement('span')
      live.style.cssText =
        'position:relative;display:inline-block;width:120px;height:20px;overflow:hidden;color:#ddd;'
      live.innerHTML =
        '<span class="live-activity-focus"><span class="live-activity-focus-counter"><span class="live-activity-focus-aligned" style="display:block">Thinking</span></span></span>'
      host.appendChild(live)
      const dots = document.createElement('span')
      dots.className = 'native-chat-activity-dots'
      dots.style.cssText = 'display:inline-flex;gap:4px;align-items:center;'
      for (let index = 0; index < 3; index += 1) {
        const dot = document.createElement('span')
        dot.style.cssText =
          'display:block;width:4px;height:4px;border-radius:99px;background:currentColor;'
        dots.appendChild(dot)
      }
      host.appendChild(dots)
      const dock = document.createElement('span')
      dock.className = 'worker-dock-dot-grid'
      dock.style.cssText = 'display:grid;grid-template-columns:repeat(3,4px);gap:2px;'
      for (let index = 0; index < 9; index += 1) {
        const dot = document.createElement('span')
        dot.style.cssText =
          'display:block;width:4px;height:4px;border-radius:99px;background:currentColor;'
        dock.appendChild(dot)
      }
      host.appendChild(dock)
      document.body.appendChild(host)
    },
    { sparkleClass, mode }
  )
}

function readAnimationSummary(page) {
  return page.evaluate(() => {
    const host = document.querySelector('[data-tavro-thinking-bench]')
    if (!host) {
      return { total: 0, running: 0, names: [], targets: [] }
    }
    const animations = document
      .getAnimations({ subtree: true })
      .filter((animation) => animation.effect?.target && host.contains(animation.effect.target))
    const targetAnimations = animations.filter((animation) => {
      const effect = animation.effect
      return effect instanceof KeyframeEffect && effect.target instanceof Element
    })
    const targets = targetAnimations.map((animation) => {
      const style = getComputedStyle(animation.effect.target)
      return {
        tag: animation.effect.target.tagName.toLowerCase(),
        animationName: 'animationName' in animation ? animation.animationName : style.animationName,
        timing: style.animationTimingFunction,
        duration: style.animationDuration,
        playState: animation.playState
      }
    })
    return {
      total: animations.length,
      running: animations.filter((animation) => animation.playState === 'running').length,
      names: [...new Set(targets.map((target) => target.animationName))],
      targets
    }
  })
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const css = readCss(options.root)
  // The candidate replaced Tailwind's smooth animate-pulse with its stepped class.
  const sparkleClass = css.includes('.native-chat-thinking-pulse')
    ? 'native-chat-thinking-pulse'
    : 'animate-pulse'
  const electronPath = require('electron')
  if (typeof electronPath !== 'string') {
    throw new Error('electron executable path was not resolved')
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-thinking-bench-'))
  const isolatedHome = path.join(userDataDir, 'home')
  mkdirSync(isolatedHome, { recursive: true })
  const repoDir = createFixtureRepo()
  writeFileSync(
    path.join(userDataDir, 'orca-data.json'),
    `${JSON.stringify(makeCompletedOnboardingProfile(), null, 2)}\n`
  )
  const sessionId = `thinking-bench-${Date.now()}`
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
    const processInfo = await app.evaluate(({ app: electronApp, BrowserWindow }, bounds) => {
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
      const metrics = electronApp.getAppMetrics()
      return {
        browserPid: metrics.find((metric) => metric.type === 'Browser')?.pid ?? process.pid,
        rendererPid: win.webContents.getOSProcessId(),
        gpuPid: metrics.find((metric) => metric.type === 'GPU')?.pid ?? null,
        electronVersion: process.versions.electron
      }
    }, WINDOW_BOUNDS)
    const pids = {
      main: processInfo.browserPid,
      renderer: processInfo.rendererPid,
      gpu: processInfo.gpuPid
    }
    await installSyntheticThinkingLine(page, sparkleClass, options.mode)
    await sleep(options.warmupMs)
    const sampler = await app.evaluate(
      ({ app: electronApp }, { intervalMs }) => {
        const samples = []
        const read = () => {
          samples.push({
            at: Date.now(),
            processes: electronApp.getAppMetrics().map((metric) => ({
              pid: metric.pid,
              cumulativeCPUUsage: metric.cpu?.cumulativeCPUUsage ?? null,
              percentCPUUsage: metric.cpu?.percentCPUUsage ?? null
            }))
          })
        }
        read()
        const timer = setInterval(read, intervalMs)
        globalThis.__thinkingBenchSampler = {
          stop() {
            clearInterval(timer)
            read()
            return samples
          }
        }
        return true
      },
      { intervalMs: 1_000 }
    )
    await sleep(options.sampleMs)
    const cpuSamples = await app.evaluate(() => globalThis.__thinkingBenchSampler?.stop() ?? [])
    const animationSummary = await readAnimationSummary(page)
    const windowState = await page.evaluate(() => ({
      windowInactiveAttribute: document.documentElement.hasAttribute('data-window-inactive'),
      visibilityState: document.visibilityState
    }))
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
          let frames = 0
          const onFrame = () => {
            frames += 1
          }
          win.webContents.beginFrameSubscription(true, onFrame)
          setTimeout(() => {
            const elapsedMs = Date.now() - startedAt
            try {
              win.webContents.endFrameSubscription()
            } catch {}
            resolve({
              frames,
              elapsedMs,
              fps: elapsedMs > 0 ? Math.round((frames / (elapsedMs / 1000)) * 100) / 100 : 0
            })
          }, durationMs)
        }),
      options.fpsProbeMs
    )
    const result = {
      benchmark: 'tavro-thinking-motion',
      mode: options.mode,
      root: options.root,
      generatedAt: new Date().toISOString(),
      host: {
        platform: process.platform,
        arch: process.arch,
        cpus: os.cpus().length,
        loadavg: os.loadavg().map((value) => Math.round(value * 100) / 100),
        electron: processInfo.electronVersion
      },
      sparkleClass,
      sampler,
      windowState,
      animationSummary,
      cpuSummary: summarizeCpuSeries(computeCpuSeries(cpuSamples, pids)),
      fps: fpsProbe
    }
    if (options.output) {
      mkdirSync(path.dirname(options.output), { recursive: true })
      writeFileSync(options.output, `${JSON.stringify(result, null, 2)}\n`)
    }
    console.log(JSON.stringify(result, null, 2))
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
