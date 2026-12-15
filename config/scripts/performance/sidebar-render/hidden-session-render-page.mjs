// Functions in this module are serialized by Playwright and run inside the real Electron renderer.
// Keep every function self-contained: no imports or module-level helper references inside.

export function installHiddenSessionRenderProbe() {
  const store = window.__store
  if (!store) {
    throw new Error('window.__store is not available')
  }
  const projection = store.getState().agentStatusByPaneKey.projection
  const categoryOf = (channel) => {
    const separator = channel.indexOf('\0')
    return separator === -1 ? channel : channel.slice(0, separator)
  }
  const increment = (bucket, key, by = 1) => {
    bucket[key] = (bucket[key] ?? 0) + by
  }
  const counters = {
    commits: 0,
    renderedFibers: 0,
    totalFiberNodes: 0,
    commitTimes: [],
    commitsByPhase: {},
    renderedFibersByPhase: {},
    listenerCallsByCategory: {},
    zustandSubscribeCalls: 0,
    zustandUnsubscribeCalls: 0,
    zustandActiveSubscriptions: 0,
    notifyCalls: 0,
    notifiedChannelsByCategory: {},
    domMutations: { hiddenRow: 0, visibleRow: 0, other: 0 },
    longTasks: { count: 0, totalMs: 0, maxMs: 0 }
  }
  let phase = 'setup'
  const originalSubscribe = projection.subscribe.bind(projection)
  projection.subscribe = function (channel, listener) {
    const category = categoryOf(channel)
    const wrapped = function () {
      increment(counters.listenerCallsByCategory, category)
      return listener.apply(this, arguments)
    }
    return originalSubscribe(channel, wrapped)
  }
  const originalNotify = projection.notify.bind(projection)
  projection.notify = function () {
    if (!this.data.notifying) {
      counters.notifyCalls += 1
      for (const notice of this.data.notices) {
        increment(counters.notifiedChannelsByCategory, categoryOf(notice))
      }
    }
    return originalNotify()
  }
  const originalStoreSubscribe = store.subscribe.bind(store)
  store.subscribe = function (listener, selector, options) {
    counters.zustandSubscribeCalls += 1
    counters.zustandActiveSubscriptions += 1
    const unsubscribe = originalStoreSubscribe(listener, selector, options)
    let active = true
    return function () {
      if (active) {
        active = false
        counters.zustandUnsubscribeCalls += 1
        counters.zustandActiveSubscriptions -= 1
      }
      return unsubscribe()
    }
  }
  const hook = globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__
  if (hook) {
    const previousCommit = hook.onCommitFiberRoot
    hook.onCommitFiberRoot = function (rendererId, root, priorityLevel, didError) {
      try {
        counters.commits += 1
        increment(counters.commitsByPhase, phase)
        if (counters.commitTimes.length < 5000) {
          counters.commitTimes.push({ phase, at: Math.round(performance.now() * 100) / 100 })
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
            // Clear React's DevTools-only PerformedWork bit so untouched fibers do not count again.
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
        counters.totalFiberNodes += total
        increment(counters.renderedFibersByPhase, phase, rendered)
      } catch {
        // Best-effort measurement only.
      }
      return previousCommit
        ? previousCommit.call(this, rendererId, root, priorityLevel, didError)
        : undefined
    }
  }
  const rowForMutation = (record) => {
    const findFromNode = (node) => {
      if (!node) {
        return null
      }
      if (node.nodeType === 1) {
        if (node.matches && node.matches('[data-workspace-agent-row]')) {
          return node
        }
        const closest = node.closest && node.closest('[data-workspace-agent-row]')
        if (closest) {
          return closest
        }
        const descendant = node.querySelector && node.querySelector('[data-workspace-agent-row]')
        if (descendant) {
          return descendant
        }
      }
      const parent = node.parentElement || (node.nodeType === 3 ? node.parentElement : null)
      return parent && parent.closest ? parent.closest('[data-workspace-agent-row]') : null
    }
    const direct = findFromNode(record.target)
    if (direct) {
      return direct
    }
    if (record.type === 'childList') {
      for (const node of record.addedNodes) {
        const found = findFromNode(node)
        if (found) {
          return found
        }
      }
      for (const node of record.removedNodes) {
        const found = findFromNode(node)
        if (found) {
          return found
        }
      }
    }
    return null
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const row = rowForMutation(record)
      if (!row) {
        counters.domMutations.other += 1
        continue
      }
      const hidden = Boolean(row.closest('.compact-agent-expansion-grid[aria-hidden="true"]'))
      counters.domMutations[hidden ? 'hiddenRow' : 'visibleRow'] += 1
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
    }
  } catch {
    // Best-effort measurement only.
  }
  const cloneCounters = () => ({
    commits: counters.commits,
    renderedFibers: counters.renderedFibers,
    totalFiberNodes: counters.totalFiberNodes,
    commitTimes: counters.commitTimes.slice(),
    commitsByPhase: { ...counters.commitsByPhase },
    renderedFibersByPhase: { ...counters.renderedFibersByPhase },
    listenerCallsByCategory: { ...counters.listenerCallsByCategory },
    zustandSubscribeCalls: counters.zustandSubscribeCalls,
    zustandUnsubscribeCalls: counters.zustandUnsubscribeCalls,
    zustandActiveSubscriptions: counters.zustandActiveSubscriptions,
    notifyCalls: counters.notifyCalls,
    notifiedChannelsByCategory: { ...counters.notifiedChannelsByCategory },
    domMutations: { ...counters.domMutations },
    longTasks: { ...counters.longTasks }
  })
  const snapshot = () => {
    const currentProjection = store.getState().agentStatusByPaneKey.projection
    const activeByCategory = {}
    let activeTotal = 0
    let channelCount = 0
    for (const [channel, listeners] of currentProjection.data.listeners) {
      channelCount += 1
      activeByCategory[categoryOf(channel)] =
        (activeByCategory[categoryOf(channel)] ?? 0) + listeners.size
      activeTotal += listeners.size
    }
    const rowElements = [...document.querySelectorAll('[data-workspace-agent-row]')]
    let hiddenRows = 0
    let visibleRows = 0
    for (const row of rowElements) {
      if (row.closest('.compact-agent-expansion-grid[aria-hidden="true"]')) {
        hiddenRows += 1
      } else {
        visibleRows += 1
      }
    }
    const cards = [...document.querySelectorAll('[data-worktree-card-surface]')]
    const summaryButtons = [...document.querySelectorAll('.compact-agent-summary-button')]
    const worktreeIds = cards
      .map((card) => {
        const host = card.closest('[data-worktree-id]')
        return host ? host.getAttribute('data-worktree-id') : null
      })
      .filter(Boolean)
    return {
      capturedAt: Date.now(),
      performanceNow: Math.round(performance.now() * 100) / 100,
      phase,
      viewport: {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio
      },
      projectionSameInstance: currentProjection === projection,
      activeProjectionListenersByCategory: activeByCategory,
      activeProjectionListenerTotal: activeTotal,
      activeProjectionChannels: channelCount,
      dom: {
        cards: cards.length,
        worktreeIds,
        summaryButtons: summaryButtons.length,
        expansionGrids: document.querySelectorAll('.compact-agent-expansion-grid').length,
        ariaHiddenExpansionGrids: document.querySelectorAll(
          '.compact-agent-expansion-grid[aria-hidden="true"]'
        ).length,
        mountedRows: rowElements.length,
        hiddenRows,
        visibleRows
      },
      counters: cloneCounters()
    }
  }
  window.__perf2Probe = {
    snapshot,
    setPhase(nextPhase) {
      phase = nextPhase
    },
    resetMeasurement() {
      counters.commits = 0
      counters.renderedFibers = 0
      counters.totalFiberNodes = 0
      counters.commitTimes = []
      counters.commitsByPhase = {}
      counters.renderedFibersByPhase = {}
      counters.listenerCallsByCategory = {}
      counters.zustandSubscribeCalls = 0
      counters.zustandUnsubscribeCalls = 0
      counters.notifyCalls = 0
      counters.notifiedChannelsByCategory = {}
      counters.domMutations = { hiddenRow: 0, visibleRow: 0, other: 0 }
      counters.longTasks = { count: 0, totalMs: 0, maxMs: 0 }
      phase = 'idle'
      return snapshot()
    }
  }
  return snapshot()
}

export async function seedHiddenSessionFixture({ repoPath, sessionsPerWorktree = 10 }) {
  const store = window.__store
  if (!store) {
    throw new Error('window.__store is not available')
  }
  const added = await window.api.repos.add({ path: repoPath })
  if ('error' in added) {
    throw new Error(`repos.add failed: ${JSON.stringify(added.error)}`)
  }
  let repo
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await store.getState().fetchRepos({ runtimeEnvironmentId: null })
    repo = store.getState().repos.find((candidate) => candidate.id === added.repo.id)
    if (repo) {
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (!repo) {
    throw new Error('repo not found after add')
  }
  await store.getState().fetchWorktrees(repo.id, { requireAuthoritative: true })
  const importedWorktreePaths = (store.getState().detectedWorktreesByRepo[repo.id]?.worktrees ?? [])
    .filter((worktree) => !worktree.selectedCheckout)
    .map((worktree) => worktree.path)
  await store.getState().updateRepo(repo.id, {
    externalWorktreeVisibility: 'show',
    importedExternalWorktreePaths: importedWorktreePaths,
    externalWorktreeInboxBaselinePaths: importedWorktreePaths
  })
  await store.getState().fetchWorktrees(repo.id, { requireAuthoritative: true })
  const state = store.getState()
  state.setActiveView('terminal')
  state.setSidebarOpen(true)
  state.setGroupBy('none')
  state.setSortBy('recent')
  state.setShowActiveOnly(false)
  state.setShowSleepingWorkspaces(true)
  state.setHideDefaultBranchWorkspace(false)
  state.setFilterRepoIds([])
  state.setWorktreeCardMode('Default')
  state.setAgentActivityDisplayMode('compact')
  const worktrees = Object.values(store.getState().worktreesByRepo)
    .flat()
    .filter((worktree) => !worktree.isArchived)
    .sort((left, right) => left.path.localeCompare(right.path))
  const fixtureNow = Date.now()
  const sessions = []
  worktrees.forEach((worktree, worktreeIndex) => {
    const next = store.getState()
    const tab =
      next.tabsByWorktree[worktree.id]?.[0] ??
      next.createTab(worktree.id, undefined, undefined, {
        activate: false,
        id: `perf2-tab-${worktreeIndex}`
      })
    if (!tab) {
      throw new Error(`failed to create tab for worktree ${worktree.id}`)
    }
    for (let sessionIndex = 0; sessionIndex < sessionsPerWorktree; sessionIndex += 1) {
      const agentType = sessionIndex % 2 === 0 ? 'codex' : 'claude'
      const leafSequence =
        BigInt(worktreeIndex) * BigInt(sessionsPerWorktree) + BigInt(sessionIndex + 1)
      const leafId = `00000000-0000-4000-8000-${leafSequence.toString(16).padStart(12, '0')}`
      const paneKey = `${tab.id}:${leafId}`
      const prompt = `Perf2 session ${worktreeIndex + 1}.${sessionIndex + 1}`
      store
        .getState()
        .setAgentStatus(
          paneKey,
          { state: 'working', prompt, agentType },
          agentType,
          { updatedAt: fixtureNow, stateStartedAt: fixtureNow },
          { tabId: tab.id, worktreeId: worktree.id }
        )
      sessions.push({
        index: worktreeIndex * sessionsPerWorktree + sessionIndex,
        worktreeId: worktree.id,
        tabId: tab.id,
        paneKey,
        agentType,
        prompt
      })
    }
  })
  return {
    repoId: repo.id,
    seededAt: fixtureNow,
    worktreeCount: worktrees.length,
    worktrees: worktrees.map((worktree) => ({
      id: worktree.id,
      path: worktree.path,
      displayName: worktree.displayName
    })),
    sessionCount: sessions.length,
    sessions
  }
}

export async function configureHiddenExpansionArm({ worktreeIds, settleMs = 600 }) {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const waitFor = async (predicate, timeoutMs = 15000) => {
    const startedAt = performance.now()
    while (performance.now() - startedAt < timeoutMs) {
      const value = predicate()
      if (value) {
        return value
      }
      await delay(25)
    }
    throw new Error('Timed out waiting for collapsed/expanded project card state')
  }
  const cardFor = (worktreeId) => {
    const hosts = [...document.querySelectorAll('[data-worktree-id]')].filter(
      (element) => element.getAttribute('data-worktree-id') === worktreeId
    )
    for (const host of hosts) {
      const surface = host.matches('[data-worktree-card-surface]')
        ? host
        : host.querySelector('[data-worktree-card-surface]')
      if (surface) {
        return surface
      }
    }
    return null
  }
  const summaryButtonFor = (worktreeId) => {
    const card = cardFor(worktreeId)
    return card ? card.querySelector('.compact-agent-summary-button') : null
  }
  const expandedStates = []
  for (const worktreeId of worktreeIds) {
    const card = await waitFor(() => cardFor(worktreeId))
    const button = await waitFor(() => summaryButtonFor(worktreeId))
    if (button.getAttribute('aria-expanded') === 'true') {
      button.click()
      await delay(settleMs)
    }
    button.click()
    await waitFor(() => {
      const currentButton = summaryButtonFor(worktreeId)
      const currentCard = cardFor(worktreeId)
      return (
        currentButton?.getAttribute('aria-expanded') === 'true' &&
        currentCard &&
        currentCard.querySelectorAll('[data-workspace-agent-row]').length >= 10
      )
    })
    await delay(220)
    const rowsWhileExpanded = card.querySelectorAll('[data-workspace-agent-row]').length
    summaryButtonFor(worktreeId).click()
    await waitFor(() => summaryButtonFor(worktreeId)?.getAttribute('aria-expanded') === 'false')
    await delay(settleMs)
    expandedStates.push({
      worktreeId,
      rowsWhileExpanded,
      rowsAfterCollapse:
        cardFor(worktreeId)?.querySelectorAll('[data-workspace-agent-row]').length ?? 0
    })
  }
  await delay(300)
  return {
    expandedStates,
    snapshot: window.__perf2Probe.snapshot()
  }
}

export async function replayHiddenSessionEvents({ sessions, eventCount, eventSpanMs, totalMs }) {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const store = window.__store
  if (!store) {
    throw new Error('window.__store is not available')
  }
  const phaseStarted = performance.now()
  const states = ['done', 'failed', 'waiting', 'working']
  const applied = []
  let errors = 0
  for (let index = 0; index < eventCount; index += 1) {
    const targetAt = phaseStarted + (index * eventSpanMs) / Math.max(1, eventCount)
    const wait = targetAt - performance.now()
    if (wait > 0) {
      await delay(wait)
    }
    const session = sessions[(index * 7 + 3) % sessions.length]
    const state = states[index % states.length]
    const updatedAt = Date.now()
    try {
      store.getState().setAgentStatus(
        session.paneKey,
        {
          state,
          prompt: `${session.prompt} update ${index + 1}`,
          agentType: session.agentType
        },
        session.agentType,
        { updatedAt },
        { tabId: session.tabId, worktreeId: session.worktreeId }
      )
      applied.push({ index, paneKey: session.paneKey, state })
    } catch {
      errors += 1
    }
  }
  const elapsedMs = performance.now() - phaseStarted
  const remainingMs = Math.max(0, totalMs - elapsedMs)
  if (remainingMs > 0) {
    await delay(remainingMs)
  }
  const liveMap = store.getState().agentStatusByPaneKey
  const liveSessions = typeof liveMap.size === 'number' ? liveMap.size : Object.keys(liveMap).length
  return {
    eventsRequested: eventCount,
    eventsApplied: applied.length,
    errors,
    elapsedMs: Math.round(performance.now() - phaseStarted),
    liveSessions,
    expandedStatesSample: applied.slice(0, 4)
  }
}

export function collectHiddenFixtureState() {
  const store = window.__store
  const state = store.getState()
  const worktrees = Object.values(state.worktreesByRepo).flat()
  const currentProjection = state.agentStatusByPaneKey.projection
  const rowsByWorktree = {}
  for (const worktree of worktrees) {
    rowsByWorktree[worktree.id] = currentProjection.display.roots(worktree.id).length
  }
  return {
    worktreeCount: worktrees.length,
    liveSessionCount: state.agentStatusByPaneKey.size,
    rowsByWorktree,
    displayMode: state.agentActivityDisplayMode,
    cardMode: state.worktreeCardMode,
    groupBy: state.groupBy
  }
}
