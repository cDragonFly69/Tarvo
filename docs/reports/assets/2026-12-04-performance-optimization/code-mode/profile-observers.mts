import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from '@stablyai/playwright-test'
import type { WebFrameMain } from 'electron'
import { observeCodeConversationSlot } from '../../../../../src/main/code-workbench/code-conversation-slot-observer'
import { observeCodeWorkbenchTheme } from '../../../../../src/main/code-workbench/code-server-theme-observer'
import {
  CODE_CONVERSATION_SLOT_CHANNEL,
  parseCodeConversationSlot
} from '../../../../../src/shared/code-workbench/code-conversation-slot'
import {
  CODE_WORKBENCH_THEME_CHANNEL,
  parseCodeWorkbenchTheme
} from '../../../../../src/shared/code-workbench/code-workbench-theme'

type ObservationCounters = {
  mutationCallbacks: number
  resizeCallbacks: number
  layoutReads: number
  styleReads: number
}

declare global {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Window augmentation requires declaration merging.
  interface Window {
    observations: unknown[]
    observationCounters: ObservationCounters
    observationTargets: Set<Node>[]
    resetCounters(): void
  }
}

const evidence = resolve(process.argv[2] ?? import.meta.dirname)
await mkdir(evidence, { recursive: true })
const scripts: string[] = []
const frameSink = { executeJavaScript: async (source: string) => void scripts.push(source) }
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: observer injection only calls executeJavaScript; captured scripts run in the real Chromium frame below.
const captureFrame = frameSink as WebFrameMain
await observeCodeConversationSlot(captureFrame, 'observer-profile', 'null')
await observeCodeWorkbenchTheme(captureFrame, 'observer-profile', 'null')
const channels = [CODE_CONVERSATION_SLOT_CHANNEL, CODE_WORKBENCH_THEME_CHANNEL]
const viewport = { width: 1440, height: 960 }
const report: Record<string, unknown> = {
  date: '2026-12-04',
  node: process.version,
  viewport,
  methodology:
    'Real Chromium iframe, production observer scripts, 30 DOM/layout/theme mutations per arm. Retained arm stays observing while CSS-hidden, paused arm receives the visibility protocol. This is an isolated observer benchmark, not a full Tavro/VS Code memory or lifecycle measurement.',
  fullAppMemoryMeasured: false,
  passed: false
}
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport })
  await page.setContent('<iframe style="width:1200px;height:800px;border:0"></iframe>')
  const frame = page.frames().find((candidate) => candidate !== page.mainFrame())!
  await frame.setContent(
    '<div class="monaco-workbench vs-dark" style="--vscode-editor-background:#111111;--vscode-editor-foreground:#eeeeee"><div id="workbench.view.extension.dravion-chat"><div class="pane-body" style="width:320px;height:600px">Conversation fixture</div></div></div>'
  )
  await page.evaluate(() => {
    window.observations = []
    window.addEventListener('message', (event: MessageEvent<unknown>) =>
      window.observations.push(event.data)
    )
  })
  await frame.evaluate(() => {
    const counters = { mutationCallbacks: 0, resizeCallbacks: 0, layoutReads: 0, styleReads: 0 }
    const targets: Set<Node>[] = []
    const OriginalMutationObserver = MutationObserver
    const OriginalResizeObserver = ResizeObserver
    window.MutationObserver = class extends OriginalMutationObserver {
      targets = new Set<Node>()
      constructor(callback: MutationCallback) {
        super((records, observer) => {
          counters.mutationCallbacks++
          callback(records, observer)
        })
        targets.push(this.targets)
      }
      observe(target: Node, options: MutationObserverInit): void {
        this.targets.add(target)
        super.observe(target, options)
      }
      disconnect(): void {
        this.targets.clear()
        super.disconnect()
      }
    }
    window.ResizeObserver = class extends OriginalResizeObserver {
      targets = new Set<Node>()
      constructor(callback: ResizeObserverCallback) {
        super((records, observer) => {
          counters.resizeCallbacks++
          callback(records, observer)
        })
        targets.push(this.targets)
      }
      observe(target: Element, options?: ResizeObserverOptions): void {
        this.targets.add(target)
        super.observe(target, options)
      }
      disconnect(): void {
        this.targets.clear()
        super.disconnect()
      }
    }
    const bounds = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      counters.layoutReads++
      return bounds.call(this)
    }
    const styles = window.getComputedStyle
    window.getComputedStyle = (element, pseudo) => {
      counters.styleReads++
      return styles(element, pseudo)
    }
    window.observationCounters = counters
    window.observationTargets = targets
    window.resetCounters = () => {
      counters.mutationCallbacks = 0
      counters.resizeCallbacks = 0
      counters.layoutReads = 0
      counters.styleReads = 0
    }
  })
  for (const script of scripts) {
    await frame.evaluate(script)
  }
  const visibility = async (visible: boolean, sessionId = 'observer-profile'): Promise<void> => {
    await page.evaluate(
      ({ channels, visible, sessionId }) => {
        for (const channel of channels) {
          document
            .querySelector('iframe')!
            .contentWindow!.postMessage({ channel, sessionId, action: 'setVisible', visible }, '*')
        }
      },
      { channels, visible, sessionId }
    )
    await frame.evaluate(() => new Promise((resolve) => setTimeout(resolve, 40)))
  }
  const readCounters = () =>
    frame.evaluate(() => ({
      ...window.observationCounters,
      observedTargets: window.observationTargets.reduce((total, targets) => total + targets.size, 0)
    }))
  const workload = async () => {
    await frame.evaluate(async () => {
      window.resetCounters()
      const body = document.querySelector<HTMLElement>('.pane-body')
      const workbench = document.querySelector<HTMLElement>('.monaco-workbench')
      if (!body || !workbench) {
        throw new Error('Observer fixture elements are missing')
      }
      for (let index = 0; index < 30; index++) {
        body.style.width = `${320 + index}px`
        workbench.style.setProperty('--vscode-editor-background', index % 2 ? '#222222' : '#333333')
        const node = document.createElement('span')
        document.body.append(node)
        node.remove()
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    return readCounters()
  }
  assert.equal((await readCounters()).observedTargets, 0)
  await frame.evaluate((channels) => {
    for (const channel of channels) {
      const data = { channel, sessionId: 'observer-profile', action: 'setVisible', visible: true }
      window.dispatchEvent(
        new MessageEvent('message', { source: parent, origin: 'https://untrusted.example', data })
      )
      window.dispatchEvent(new MessageEvent('message', { source: window, origin: 'null', data }))
    }
  }, channels)
  assert.equal((await readCounters()).observedTargets, 0)
  await visibility(true, 'wrong-session')
  assert.equal((await readCounters()).observedTargets, 0)
  report.rejectedUntrustedOriginSourceSession = true
  await visibility(true)
  assert.ok((await readCounters()).observedTargets > 0)
  await page.evaluate(() => {
    document.querySelector('iframe')!.style.visibility = 'hidden'
  })
  const retained = await workload()
  assert.ok(retained.mutationCallbacks > 0 && retained.styleReads > 0 && retained.layoutReads > 0)
  report.hiddenRetained = retained
  await visibility(false)
  const paused = await workload()
  assert.deepEqual(paused, {
    mutationCallbacks: 0,
    resizeCallbacks: 0,
    layoutReads: 0,
    styleReads: 0,
    observedTargets: 0
  })
  report.hiddenPaused = paused
  await page.evaluate(() => {
    document.querySelector('iframe')!.style.visibility = 'visible'
  })
  await visibility(true)
  const resumed = await page.evaluate(() => window.observations.slice(-2))
  assert.ok(
    resumed.some(
      (value) =>
        value &&
        typeof value === 'object' &&
        'slot' in value &&
        parseCodeConversationSlot(value.slot, viewport)?.width === 349
    )
  )
  assert.ok(
    resumed.some(
      (value) =>
        value &&
        typeof value === 'object' &&
        'theme' in value &&
        parseCodeWorkbenchTheme(value.theme)?.tokens['--background'] === '#222222'
    )
  )
  report.resumedMessages = resumed
  for (let index = 0; index < 10; index++) {
    await visibility(false)
    assert.equal((await readCounters()).observedTargets, 0)
    await visibility(true)
  }
  report.repeatHideShowCycles = 10
  await frame.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  assert.equal((await readCounters()).observedTargets, 0)
  report.pagehideReleasedTargets = true
  report.passed = true
} catch (error) {
  report.error = error instanceof Error ? error.stack : String(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  report.browserClosed = browser ? !browser.isConnected() : true
  await writeFile(join(evidence, 'observer-profile.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify(report, null, 2))
}
