// Functions in this module are serialized by Playwright and run inside the real Electron renderer.
// Keep every function self-contained: no imports or module-level helper references inside.

export async function setupWorkspaceInPage({ repoPath }) {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const store = window.__store
  if (!store) {
    throw new Error('window.__store is not available')
  }
  const added = await window.api.repos.add({ path: repoPath })
  if ('error' in added) {
    throw new Error(`repos.add failed: ${JSON.stringify(added.error)}`)
  }
  await store.getState().updateSettings({ nativeChatProviders: { claude: true, codex: true } })
  let repo = null
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await store.getState().fetchRepos({ runtimeEnvironmentId: null })
    repo = store.getState().repos.find((candidate) => candidate.id === added.repo.id)
    if (repo) {
      break
    }
    await delay(100)
  }
  if (!repo) {
    throw new Error('repo was not available after add')
  }
  await store.getState().fetchWorktrees(repo.id, { requireAuthoritative: true })
  let worktree = (store.getState().worktreesByRepo[repo.id] ?? [])[0]
  for (let attempt = 0; attempt < 60 && !worktree; attempt += 1) {
    await delay(100)
    await store.getState().fetchWorktrees(repo.id)
    worktree = (store.getState().worktreesByRepo[repo.id] ?? [])[0]
  }
  if (!worktree) {
    throw new Error('worktree was not available after add')
  }
  store.getState().setActiveWorktree(worktree.id)
  store.getState().setActiveView('terminal')
  await delay(400)
  let tabs = store.getState().tabsByWorktree[worktree.id] ?? []
  if (!tabs[0]) {
    store.getState().createTab(worktree.id)
    for (let attempt = 0; attempt < 40 && !tabs[0]; attempt += 1) {
      await delay(100)
      tabs = store.getState().tabsByWorktree[worktree.id] ?? []
    }
  }
  if (!tabs[0]) {
    throw new Error('terminal tab was not created')
  }
  return {
    repoId: repo.id,
    worktreeId: worktree.id,
    tabId: tabs[0].id
  }
}

export function resolvePaneDescriptorInPage(tabId) {
  const store = window.__store
  const state = store?.getState()
  if (!state) {
    return { ready: false, reason: 'store-unavailable' }
  }
  const manager = window.__paneManagers?.get(tabId)
  if (!manager) {
    return { ready: false, reason: 'pane-manager-missing' }
  }
  const activePane = manager.getActivePane?.() ?? manager.getPanes?.()[0]
  const leafId = activePane?.leafId ?? null
  const layout = state.terminalLayoutsByTabId[tabId]
  if (!leafId || layout?.ptyIdsByLeafId?.[leafId] === undefined) {
    return { ready: false, reason: 'layout-not-ready', leafId }
  }
  return {
    ready: true,
    tabId,
    leafId,
    paneKey: `${tabId}:${leafId}`,
    activeWorktreeId: state.activeWorktreeId
  }
}

export function attachChatInPage({ descriptor, worktreeId, sessionId, transcriptPath }) {
  const store = window.__store
  if (!store) {
    throw new Error('window.__store is not available')
  }
  const state = store.getState()
  const paneKey = `${descriptor.tabId}:${descriptor.leafId}`
  state.setAgentStatus(
    paneKey,
    { state: 'done', prompt: 'Renderer GPU idle benchmark chat', agentType: 'claude' },
    'Claude',
    undefined,
    { worktreeId },
    { providerSession: { key: 'session_id', id: sessionId, transcriptPath } }
  )
  const unified =
    (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (candidate) => candidate.entityId === descriptor.tabId
    ) ?? (state.unifiedTabsByWorktree[worktreeId] ?? [])[0]
  if (!unified) {
    throw new Error('unified tab was not found for chat toggle')
  }
  if (unified.viewMode !== 'chat') {
    state.toggleTabViewMode(unified.id)
  }
  return { paneKey, unifiedTabId: unified.id }
}

export function installRendererGpuProbe() {
  const store = window.__store
  if (!store) {
    throw new Error('window.__store is not available')
  }
  const increment = (bucket, key, by = 1) => {
    bucket[key] = (bucket[key] ?? 0) + by
  }
  const counters = {
    commits: 0,
    renderedFibers: 0,
    commitTimes: [],
    domMutations: { childList: 0, attributes: 0, characterData: 0, total: 0 },
    longTasks: { count: 0, totalMs: 0, maxMs: 0 }
  }
  const hook = globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__
  if (hook) {
    const previousCommit = hook.onCommitFiberRoot
    hook.onCommitFiberRoot = function (rendererId, root, priorityLevel, didError) {
      try {
        counters.commits += 1
        if (counters.commitTimes.length < 5000) {
          counters.commitTimes.push(Math.round(performance.now() * 100) / 100)
        }
        let rendered = 0
        let total = 0
        const stack = [root && root.current]
        while (stack.length > 0) {
          const fiber = stack.pop()
          if (!fiber) {
            continue
          }
          total += 1
          if (typeof fiber.flags === 'number' && (fiber.flags & 1) === 1) {
            rendered += 1
            fiber.flags &= ~1
          }
          if (total < 200000) {
            if (fiber.child) {
              stack.push(fiber.child)
            }
            if (fiber.sibling) {
              stack.push(fiber.sibling)
            }
          }
        }
        counters.renderedFibers += rendered
      } catch {
        // Best-effort measurement only.
      }
      return previousCommit
        ? previousCommit.call(this, rendererId, root, priorityLevel, didError)
        : undefined
    }
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      counters.domMutations.total += 1
      increment(counters.domMutations, record.type)
    }
  })
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true
  })
  try {
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      const longTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          counters.longTasks.count += 1
          counters.longTasks.totalMs += entry.duration
          counters.longTasks.maxMs = Math.max(counters.longTasks.maxMs, entry.duration)
        }
      })
      longTaskObserver.observe({ type: 'longtask', buffered: false })
      globalThis.__tavroRendererGpuLongTaskObserver = longTaskObserver
    }
  } catch {
    // Best-effort measurement only.
  }
  const snapshot = () => {
    const root = document.querySelector('[data-native-chat-root="true"]')
    const runningAnimations = document
      .getAnimations({ subtree: true })
      .filter((animation) => animation.playState === 'running')
      .map((animation) => animation.animationName)
    const animationCounts = {}
    for (const name of runningAnimations) {
      animationCounts[name] = (animationCounts[name] ?? 0) + 1
    }
    const state = store.getState()
    return {
      capturedAt: new Date().toISOString(),
      performanceNow: Math.round(performance.now() * 100) / 100,
      visibilityState: document.visibilityState,
      hasFocus: document.hasFocus(),
      viewport: {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio
      },
      chat: {
        rootPresent: root !== null,
        rootVisible: root ? root.checkVisibility() : false,
        messageRows: document.querySelectorAll('[data-native-chat-message-id]').length,
        tail: root ? (root.textContent ?? '').slice(-160) : null
      },
      runningAnimationCount: runningAnimations.length,
      runningAnimationCounts: animationCounts,
      activeStatus: state.agentStatusByPaneKey?.size ?? null,
      counters: {
        commits: counters.commits,
        renderedFibers: counters.renderedFibers,
        commitTimes: counters.commitTimes.slice(),
        domMutations: { ...counters.domMutations },
        longTasks: { ...counters.longTasks }
      }
    }
  }
  window.__rendererGpuProbe = {
    snapshot,
    resetMeasurement() {
      counters.commits = 0
      counters.renderedFibers = 0
      counters.commitTimes = []
      counters.domMutations = { childList: 0, attributes: 0, characterData: 0, total: 0 }
      counters.longTasks = { count: 0, totalMs: 0, maxMs: 0 }
      return snapshot()
    }
  }
  return snapshot()
}
