#!/usr/bin/env node
// Functional regression check after the renderer idle fix: background delivery, approval card, typing and scrolling.
import { _electron as electron } from '@stablyai/playwright-test'
import { createRequire } from 'node:module'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  CHAT_READY_MARKER,
  WINDOW_BOUNDS,
  appendToolEvent,
  cleanInheritedEnv,
  createFixtureRepo,
  gitHead,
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

function parseArgs(argv) {
  const options = {
    output: path.join(
      ROOT,
      'docs',
      'reports',
      'assets',
      '2026-12-15-perf-renderer-gpu-idle-spin',
      'interaction-check.json'
    ),
    skipBuild: false
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--output') {
      options.output = path.resolve(argv[index + 1])
      index += 1
    } else if (arg === '--skip-build') {
      options.skipBuild = true
    } else if (arg === '--help') {
      console.log(
        'Usage: node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-interaction-check.mjs [--output path] [--skip-build]'
      )
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return options
}

function transcriptLine({ type, uuid, message, sessionId, cwd, timestamp }) {
  return `${JSON.stringify({
    parentUuid: null,
    isSidechain: false,
    type,
    uuid,
    timestamp: new Date(timestamp).toISOString(),
    sessionId,
    cwd,
    message
  })}\n`
}

async function waitForLatency(page, predicate, arg, timeoutMs, startedAt) {
  await page.waitForFunction(predicate, arg, { timeout: timeoutMs, polling: 20 })
  const seenAt = Date.now()
  return { latencyMs: seenAt - startedAt, observedAt: new Date(seenAt).toISOString() }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (!options.skipBuild) {
    throw new Error('Interaction check expects an existing e2e build; pass --skip-build')
  }
  const electronPath = require('electron')
  if (typeof electronPath !== 'string') {
    throw new Error('electron executable path was not resolved')
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-renderer-gpu-idle-check-'))
  const isolatedHome = path.join(userDataDir, 'home')
  mkdirSync(isolatedHome, { recursive: true })
  const repoDir = createFixtureRepo()
  writeFileSync(
    path.join(userDataDir, 'orca-data.json'),
    `${JSON.stringify(makeCompletedOnboardingProfile(), null, 2)}\n`
  )
  const sessionId = `interaction-${Date.now()}`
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
    const attached = await page.evaluate(attachChatInPage, {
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
    await app.evaluate(({ BrowserWindow }, bounds) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setBounds(bounds)
      win.hide()
    }, WINDOW_BOUNDS)
    await sleep(1000)
    const results = {
      hiddenMessage: null,
      hiddenToolEvents: null,
      hiddenUnread: null,
      hiddenPermission: null,
      hiddenError: null,
      restoredWindow: null,
      typing: null,
      scrolling: null
    }
    const messageMarker = `HIDDEN-MESSAGE-${Date.now()}`
    const messageStarted = Date.now()
    appendFileSync(
      transcriptPath,
      transcriptLine({
        type: 'assistant',
        uuid: `hidden-message-${Date.now()}`,
        timestamp: messageStarted,
        sessionId,
        cwd: repoDir,
        message: {
          id: `hidden-message-${Date.now()}`,
          role: 'assistant',
          model: 'claude-opus-4',
          content: [{ type: 'text', text: `${messageMarker} delivered while hidden.` }]
        }
      })
    )
    const hiddenMessageWait = await waitForLatency(
      page,
      (marker) => {
        const root = document.querySelector('[data-native-chat-root="true"]')
        return Boolean(root && root.textContent?.includes(marker))
      },
      messageMarker,
      20_000,
      messageStarted
    )
    results.hiddenMessage = { marker: messageMarker, ...hiddenMessageWait }

    const toolStarted = Date.now()
    for (let index = 0; index < 12; index += 1) {
      appendToolEvent({
        filePath: transcriptPath,
        sessionId,
        cwd: repoDir,
        eventIndex: index,
        now: Date.now()
      })
      await sleep(40)
    }
    const toolApplied = await waitForLatency(
      page,
      () => {
        const root = document.querySelector('[data-native-chat-root="true"]')
        return Boolean(root && /Ran \d+ commands/.test(root.textContent ?? ''))
      },
      undefined,
      20_000,
      toolStarted
    )
    results.hiddenToolEvents = { events: 12, ...toolApplied }

    const unreadStarted = Date.now()
    const unread = await page.evaluate(
      ({ paneKey, worktreeId, tabId }) => {
        const store = window.__store
        store.getState().markAgentAttentionUnread({
          workspaceId: worktreeId,
          subjectKey: paneKey,
          groupId: tabId,
          reason: 'agent-completion'
        })
        const state = store.getState()
        return {
          unreadAgentCompletionPanes: { ...state.unreadAgentCompletionPanes },
          unreadTerminalTabs: { ...state.unreadTerminalTabs },
          unreadTerminalPanes: { ...state.unreadTerminalPanes }
        }
      },
      { paneKey: attached.paneKey, worktreeId: workspace.worktreeId, tabId: workspace.tabId }
    )
    results.hiddenUnread = {
      latencyMs: Date.now() - unreadStarted,
      completionMarker: unread.unreadAgentCompletionPanes[attached.paneKey] ?? null,
      tabMarker: unread.unreadTerminalTabs[workspace.tabId] ?? null,
      paneMarker: unread.unreadTerminalPanes[attached.paneKey] ?? null
    }

    const permissionStarted = Date.now()
    await page.evaluate(
      ({ paneKey, worktreeId, sessionId, transcriptPath }) => {
        const store = window.__store
        store.getState().setAgentStatus(
          paneKey,
          {
            state: 'waiting',
            prompt: 'Renderer GPU idle benchmark chat',
            agentType: 'claude',
            toolName: 'Bash',
            interactivePrompt: JSON.stringify({ approval: { tool: 'Bash', summary: 'npm test' } })
          },
          'Claude',
          undefined,
          { worktreeId },
          { providerSession: { key: 'session_id', id: sessionId, transcriptPath } }
        )
      },
      {
        paneKey: attached.paneKey,
        worktreeId: workspace.worktreeId,
        sessionId,
        transcriptPath
      }
    )
    const permissionWait = await waitForLatency(
      page,
      () => document.querySelector('[data-native-chat-approval-card="true"]') !== null,
      undefined,
      20_000,
      permissionStarted
    )
    results.hiddenPermission = {
      ...permissionWait,
      cardVisible: await page.evaluate(
        () =>
          document.querySelector('[data-native-chat-approval-card="true"]')?.checkVisibility() ??
          false
      )
    }
    if (!results.hiddenPermission.cardVisible) {
      throw new Error(
        `Permission approval card was not visible while hidden: ${JSON.stringify(results.hiddenPermission)}`
      )
    }

    const errorStarted = Date.now()
    const errorMarker = `AGENT-ERROR-${Date.now()}`
    appendFileSync(
      transcriptPath,
      transcriptLine({
        type: 'assistant',
        uuid: `hidden-error-${Date.now()}`,
        timestamp: errorStarted,
        sessionId,
        cwd: repoDir,
        message: {
          id: `hidden-error-${Date.now()}`,
          role: 'assistant',
          model: 'claude-opus-4',
          content: [{ type: 'text', text: `${errorMarker} provider failure surfaced.` }]
        }
      })
    )
    const errorWait = await waitForLatency(
      page,
      (marker) => {
        const root = document.querySelector('[data-native-chat-root="true"]')
        return Boolean(root && root.textContent?.includes(marker))
      },
      errorMarker,
      20_000,
      errorStarted
    )
    results.hiddenError = { marker: errorMarker, ...errorWait }

    const restoreStarted = Date.now()
    const windowState = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setOpacity(0.01)
      win.setHasShadow(false)
      try {
        win.setFocusable(false)
      } catch {}
      try {
        win.setIgnoreMouseEvents(true)
      } catch {}
      win.showInactive()
      return { visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() }
    })
    const restoredChat = await page.evaluate((marker) => {
      const root = document.querySelector('[data-native-chat-root="true"]')
      return {
        visible: root?.checkVisibility() ?? false,
        hasMessage: root?.textContent?.includes(marker) ?? false,
        hasApproval: document.querySelector('[data-native-chat-approval-card="true"]') !== null,
        viewport: [window.innerWidth, window.innerHeight]
      }
    }, messageMarker)
    results.restoredWindow = {
      latencyMs: Date.now() - restoreStarted,
      windowState,
      chat: restoredChat
    }
    if (!restoredChat.visible || !restoredChat.hasMessage || !restoredChat.hasApproval) {
      throw new Error(
        `Restored chat did not retain hidden message and approval card: ${JSON.stringify(restoredChat)}`
      )
    }
    const clearStarted = Date.now()
    await page.evaluate(
      ({ paneKey, worktreeId, sessionId, transcriptPath }) => {
        const store = window.__store
        store
          .getState()
          .setAgentStatus(
            paneKey,
            { state: 'done', prompt: 'Renderer GPU idle benchmark chat', agentType: 'claude' },
            'Claude',
            undefined,
            { worktreeId },
            { providerSession: { key: 'session_id', id: sessionId, transcriptPath } }
          )
      },
      {
        paneKey: attached.paneKey,
        worktreeId: workspace.worktreeId,
        sessionId,
        transcriptPath
      }
    )

    await page.waitForFunction(
      () => document.querySelector('[data-native-chat-approval-card="true"]') === null,
      null,
      { timeout: 10_000, polling: 20 }
    )
    results.permissionCleared = { latencyMs: Date.now() - clearStarted }

    const typing = await page.evaluate(async () => {
      const editor = document.querySelector('[data-native-chat-prompt-editor="true"]')
      if (!(editor instanceof HTMLElement)) {
        return { error: 'prompt editor was not found' }
      }
      editor.focus()
      const text = 'typing-regression-check '.repeat(10)
      const startedAt = performance.now()
      document.execCommand('insertText', false, text)
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
      const elapsedMs = performance.now() - startedAt
      return {
        elapsedMs: Math.round(elapsedMs * 100) / 100,
        editorChars: (editor.textContent ?? '').length,
        expectedChars: text.length,
        inputMethod:
          'document.execCommand("insertText") + one requestAnimationFrame (not per-key keyboard latency)'
      }
    })
    if (!typing || typing.error) {
      throw new Error(`Typing probe did not run: ${JSON.stringify(typing)}`)
    }
    if (typing.editorChars !== typing.expectedChars) {
      throw new Error(`Typing probe lost characters: ${JSON.stringify(typing)}`)
    }
    results.typing = typing

    const scrolling = await page.evaluate(async () => {
      const root = document.querySelector('[data-native-chat-root="true"]')
      if (!root) {
        return { error: 'chat root was not found' }
      }
      const candidates = [...root.querySelectorAll('*')].filter((element) => {
        const style = getComputedStyle(element)
        return (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          element.scrollHeight > element.clientHeight + 20
        )
      })
      const scroller = candidates.sort(
        (left, right) =>
          right.scrollHeight - right.clientHeight - (left.scrollHeight - left.clientHeight)
      )[0]
      if (!scroller) {
        return { error: 'scrollable transcript container was not found' }
      }
      const startedAt = performance.now()
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      scroller.scrollTop = 0
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
      const topReached = scroller.scrollTop === 0
      scroller.scrollTop = maxScroll
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
      const bottomReached = Math.abs(scroller.scrollTop - maxScroll) <= 1
      return {
        elapsedMs: Math.round((performance.now() - startedAt) * 100) / 100,
        maxScroll: Math.round(maxScroll),
        topReached,
        bottomReached,
        scrollTopAfter: Math.round(scroller.scrollTop)
      }
    })
    if (!scrolling || scrolling.error) {
      throw new Error(`Scroll probe did not run: ${JSON.stringify(scrolling)}`)
    }
    if (scrolling.maxScroll <= 0 || !scrolling.topReached || !scrolling.bottomReached) {
      throw new Error(`Scroll probe failed to reach transcript ends: ${JSON.stringify(scrolling)}`)
    }
    results.scrolling = scrolling

    const payload = {
      benchmark: 'tavro-renderer-gpu-idle-interaction-check',
      generatedAt: new Date().toISOString(),
      commit: gitHead(ROOT),
      group: 'synthetic-chat-fixture',
      results
    }
    mkdirSync(path.dirname(options.output), { recursive: true })
    writeFileSync(options.output, `${JSON.stringify(payload, null, 2)}\n`)
    console.log(JSON.stringify(payload, null, 2))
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
