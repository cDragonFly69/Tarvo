import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), arr[i + 1]])
    return acc
  }, [])
)
const appPath = resolve(args.app)
const outDir = resolve(args.out)
const runs = Number(args.runs ?? 1)
const screenshot = args.screenshot === '1'
mkdirSync(outDir, { recursive: true })

function psSnapshot() {
  const out = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,rss=,command='], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  })
  const rows = []
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)
    if (!m) continue
    rows.push({ pid: Number(m[1]), ppid: Number(m[2]), rssKb: Number(m[3]), command: m[4] })
  }
  return rows
}

function descendants(rows, rootPid) {
  const byParent = new Map()
  for (const row of rows) {
    if (!byParent.has(row.ppid)) byParent.set(row.ppid, [])
    byParent.get(row.ppid).push(row)
  }
  const result = new Set()
  const stack = [rootPid]
  while (stack.length) {
    const pid = stack.pop()
    for (const child of byParent.get(pid) ?? []) {
      if (!result.has(child.pid)) {
        result.add(child.pid)
        stack.push(child.pid)
      }
    }
  }
  return result
}

function ownedRows(rows, mainPid, appAbs, tmpRoot) {
  const desc = descendants(rows, mainPid)
  const result = []
  for (const row of rows) {
    const isAppExecutable =
      row.command.startsWith(`${appAbs}/`) || row.command.includes(`--app-path=${appAbs}/`)
    const owned =
      row.pid === mainPid ||
      desc.has(row.pid) ||
      isAppExecutable ||
      row.command.includes(tmpRoot)
    if (owned) result.push(row)
  }
  return result
}

function classify(row, mainPid) {
  const cmd = row.command
  if (row.pid === mainPid) return ['main', 'main']
  if (/(^|[\s/])tavro-rust(\s|$)/.test(cmd)) {
    const tokens = cmd.trim().split(/\s+/)
    const idx = tokens.findIndex((t) => t.endsWith('/tavro-rust') || t === 'tavro-rust')
    const sub = tokens[idx + 1] ?? 'unknown'
    return ['tavroRust', sub]
  }
  if (cmd.includes('--type=renderer')) return ['renderer', 'renderer']
  if (cmd.includes('--type=gpu-process')) return ['gpu', 'gpu']
  if (cmd.includes('--utility-sub-type=network.mojom.NetworkService')) return ['network', 'network']
  if (cmd.includes('--type=utility')) return ['utility', 'utility']
  if (cmd.includes('--type=') || cmd.includes('Dravion Helper') || cmd.includes('chrome_crashpad_handler'))
    return ['electronOther', 'electron-helper']
  const firstToken = cmd.trim().split(/\s+/)[0] ?? ''
  const firstBase = firstToken.split('/').pop() ?? ''
  if (cmd.includes('daemon-entry.js')) return ['node', 'daemon-entry.js']
  if (cmd.includes('parcel-watcher')) return ['node', 'parcel-watcher']
  if (firstBase === 'node' || cmd.includes('Tavro Agents'))
    return ['node', 'node-other']
  if (firstBase === 'git' || firstBase.startsWith('git-') || cmd.includes('/git-core/git '))
    return ['git', 'git']
  if (/(^|[\s/])(-?zsh|-?bash|-?sh|login)(\s|$)/.test(cmd)) return ['shell', 'shell']
  return ['other', 'other']
}

function summarize(rows, mainPid, appAbs, tmpRoot) {
  const owned = ownedRows(rows, mainPid, appAbs, tmpRoot)
  const groups = {
    main: [],
    renderer: [],
    gpu: [],
    network: [],
    utility: [],
    electronOther: [],
    tavroRust: [],
    node: [],
    git: [],
    shell: [],
    other: []
  }
  for (const row of owned) {
    const [group, detail] = classify(row, mainPid)
    groups[group].push({
      pid: row.pid,
      ppid: row.ppid,
      rssMb: Number((row.rssKb / 1024).toFixed(1)),
      detail,
      command: row.command.length > 500 ? `${row.command.slice(0, 500)}…` : row.command
    })
  }
  const groupRaw = {}
  for (const k of Object.keys(groups)) groupRaw[k] = []
  for (const row of owned) {
    const [group] = classify(row, mainPid)
    groupRaw[group].push(row.rssKb)
  }
  const rawRss = Object.fromEntries(
    Object.entries(groupRaw).map(([k, list]) => [
      k,
      Number((list.reduce((a, v) => a + v, 0) / 1024).toFixed(1))
    ])
  )
  const totalRssMb = Number((owned.reduce((a, r) => a + r.rssKb, 0) / 1024).toFixed(1))
  return {
    processCount: owned.length,
    totalRssMb,
    groupRssMb: rawRss,
    groups: Object.fromEntries(
      Object.entries(groups).map(([k, list]) => [
        k,
        list.map(({ pid, ppid, rssMb, detail }) => ({ pid, ppid, rssMb, detail }))
      ])
    ),
    rustSubcommands: groups.tavroRust.map((p) => ({ pid: p.pid, ppid: p.ppid, subcommand: p.detail, rssMb: p.rssMb })),
    nodeParcelWatcherCount: groups.node.filter((p) => p.detail === 'parcel-watcher').length,
    nodeDaemonEntryCount: groups.node.filter((p) => p.detail === 'daemon-entry.js').length,
    gitCount: groups.git.length,
    rawCommands: owned.map((r) => ({ pid: r.pid, ppid: r.ppid, command: r.command.slice(0, 700) }))
  }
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

async function cdpConnect(port, startAt, deadlineMs) {
  const deadline = startAt + deadlineMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      const targets = await res.json()
      const page = targets.find((t) => t.type === 'page')
      if (page?.webSocketDebuggerUrl) {
        return { page, readyMs: Date.now() - startAt }
      }
    } catch {
      // not ready yet
    }
    await sleep(100)
  }
  return null
}

function makeCdp(wsUrl) {
  return new Promise((resolveConn, reject) => {
    const ws = new WebSocket(wsUrl)
    let nextId = 1
    const pending = new Map()
    const events = []
    ws.addEventListener('open', () => {
      resolveConn({
        events,
        send(method, params = {}, timeoutMs = 10000) {
          const id = nextId++
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              pending.delete(id)
              rej(new Error(`CDP timeout: ${method}`))
            }, timeoutMs)
            pending.set(id, { res, rej, timer })
            ws.send(JSON.stringify({ id, method, params }))
          })
        },
        close() {
          try {
            ws.close()
          } catch {}
        }
      })
    })
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString())
      if (msg.id && pending.has(msg.id)) {
        const { res, rej, timer } = pending.get(msg.id)
        pending.delete(msg.id)
        clearTimeout(timer)
        if (msg.error) rej(new Error(msg.error.message))
        else res(msg.result)
        return
      }
      if (msg.method) events.push({ method: msg.method, params: msg.params })
    })
    ws.addEventListener('error', () => reject(new Error('CDP websocket error')))
  })
}

async function runOnce(index) {
  const tmpRoot = execFileSync('/usr/bin/mktemp', ['-d', '/tmp/tavro-perf-isolated-XXXXXX'], {
    encoding: 'utf8'
  }).trim()
  const realTmpRoot = resolve(tmpRoot)
  const home = join(realTmpRoot, 'home')
  const userData = join(realTmpRoot, 'user-data')
  const tmp = join(realTmpRoot, 'tmp')
  for (const dir of [
    home,
    userData,
    tmp,
    join(home, '.config'),
    join(home, '.cache'),
    join(home, '.local', 'share'),
    join(home, '.local', 'state')
  ]) {
    mkdirSync(dir, { recursive: true })
  }
  const port = await freePort()
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (key.startsWith('TAVRO_') || key.startsWith('ELECTRON_')) delete env[key]
  }
  Object.assign(env, {
    HOME: home,
    TMPDIR: tmp,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    TAVRO_E2E_HOME_DIR: home,
    TAVRO_E2E_USER_DATA_DIR: userData,
    TAVRO_USER_DATA_PATH: userData,
    TAVRO_BACKGROUND_LAUNCH: '1',
    TAVRO_E2E_HEADLESS: '1',
    TAVRO_E2E_RUNTIME_WS_PORT: '0',
    TAVRO_STARTUP_DIAGNOSTICS: '1',
    PATH: `/usr/bin:/bin:/usr/sbin:/sbin:${process.env.PATH ?? ''}`
  })
  const exe = join(appPath, 'Contents', 'MacOS', 'Tavro')
  const launchArgs = [
    `--user-data-dir=${userData}`,
    '--use-mock-keychain',
    `--remote-debugging-port=${port}`,
    '--window-size=1440,900'
  ]
  const startAt = Date.now()
  const child = spawn(exe, launchArgs, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  const logs = { stdout: '', stderr: '' }
  child.stdout.on('data', (d) => (logs.stdout += d.toString()))
  child.stderr.on('data', (d) => (logs.stderr += d.toString()))
  const exitPromise = new Promise((resolveExit) => {
    child.once('exit', (code, signal) => resolveExit({ code, signal, atMs: Date.now() - startAt }))
  })
  const milestones = {}
  const logLines = []
  const scanLog = () => {
    const combined = `${logs.stdout}\n${logs.stderr}`
    const lines = combined.split('\n')
    for (const line of lines) {
      if (!line.startsWith('[startup]')) continue
      if (logLines.includes(line)) continue
      logLines.push(line)
      const m = line.match(/^\[startup\] (\S+)\s*(.*)$/)
      if (!m) continue
      const event = m[1]
      const t = m[2].match(/(?:^|\s)t=(\d+)/)?.[1]
      if (t && milestones[event] === undefined) milestones[event] = Number(t)
    }
  }
  const logTimer = setInterval(scanLog, 100)

  const observed = new Map() // command signature -> {firstMs,lastMs,count}
  const observedSamples = new Map()
  const seenTavroSubs = new Set()
  const seenNodeKinds = new Set()
  const gitSeen = new Map()
  const pollUntil = 9_000
  const pollTimer = setInterval(() => {
    const elapsed = Date.now() - startAt
    if (elapsed > pollUntil) return
    let rows
    try {
      rows = psSnapshot()
    } catch {
      return
    }
    const owned = ownedRows(rows, child.pid, appPath, realTmpRoot)
    for (const row of owned) {
      const [group, detail] = classify(row, child.pid)
      const sig = `${group}:${detail}`
      const cur = observed.get(sig) ?? { firstMs: elapsed, lastMs: elapsed, count: 0 }
      cur.lastMs = elapsed
      cur.count += 1
      observed.set(sig, cur)
      if (group === 'tavroRust') seenTavroSubs.add(detail)
      if (group === 'node') seenNodeKinds.add(detail)
      if (!observedSamples.has(sig)) observedSamples.set(sig, row.command.slice(0, 300))
      if (group === 'git') {
        const g = gitSeen.get(row.pid)
        if (g) g.lastMs = elapsed
        else gitSeen.set(row.pid, { pid: row.pid, firstMs: elapsed, lastMs: elapsed, command: row.command.slice(0, 300) })
      }
    }
  }, 500)

  let cdp = null
  let portReadyMs = null
  let rendererReadyMs = null
  let domState = null
  let rendererExceptions = []
  let rendererLogs = []
  let screenshotPath = null
  let screenshotError = null
  try {
    const conn = await cdpConnect(port, startAt, 45_000)
    if (conn) {
      portReadyMs = conn.readyMs
      cdp = await makeCdp(conn.page.webSocketDebuggerUrl)
      await cdp.send('Runtime.enable')
      await cdp.send('Log.enable')
      await cdp.send('Page.enable')
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        try {
          const evalRes = await cdp.send(
            'Runtime.evaluate',
            {
              expression: `JSON.stringify({readyState: document.readyState, title: document.title, rootChildren: document.getElementById('root')?.children.length ?? -1, bodyTextLen: document.body?.innerText?.length ?? 0, hasApi: !!(window.api && window.api.app && typeof window.api.app.quit === 'function')})`,
              returnByValue: true
            },
            3000
          )
          const state = evalRes?.result?.value ? JSON.parse(evalRes.result.value) : null
          if (state) domState = state
          if (
            state &&
            state.readyState === 'complete' &&
            state.rootChildren > 0 &&
            state.hasApi
          ) {
            rendererReadyMs = Date.now() - startAt
            break
          }
        } catch {
          // page may still be navigating
        }
        await sleep(100)
      }
      if (rendererReadyMs && Date.now() - startAt < 30_000) {
        await sleep(1500)
        try {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, 15000)
          if (shot?.data) {
            screenshotPath = join(outDir, 'packaged-hidden-ui.png')
            writeFileSync(screenshotPath, Buffer.from(shot.data, 'base64'))
          }
        } catch (error) {
          screenshotError = String(error?.message ?? error)
        }
      }
    }
  } catch (error) {
    domState = { ...(domState ?? {}), cdpError: String(error?.message ?? error) }
  }

  // Wait until 12s then snapshot 1; 16s snapshot 2
  const waitUntil = async (ms) => {
    const remaining = startAt + ms - Date.now()
    if (remaining > 0) await sleep(remaining)
  }
  await waitUntil(12_000)
  clearInterval(pollTimer)
  scanLog()
  const steady1 = summarize(psSnapshot(), child.pid, appPath, realTmpRoot)
  await waitUntil(16_000)
  const steady2 = summarize(psSnapshot(), child.pid, appPath, realTmpRoot)
  scanLog()

  rendererExceptions = (cdp?.events ?? [])
    .filter((e) => e.method === 'Runtime.exceptionThrown' || e.method === 'Inspector.targetCrashed')
    .map((e) => ({ method: e.method, detail: e.params?.exceptionDetails?.text ?? e.params?.exceptionDetails?.exception?.description ?? '' }))
  rendererLogs = (cdp?.events ?? [])
    .filter((e) => e.method === 'Log.entryAdded' || (e.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(e.params?.type)))
    .map((e) => ({
      method: e.method,
      level: e.params?.entry?.level ?? e.params?.type,
      text: e.params?.entry?.text ?? e.params?.args?.map((a) => a.value ?? a.description).join(' ')
    }))

  // Quit via CDP window.api.app.quit
  const quitStart = Date.now()
  let quitInvoked = false
  let quitError = null
  if (cdp) {
    try {
      await cdp.send(
        'Runtime.evaluate',
        {
          expression: `setTimeout(() => { void window.api.app.quit(); }, 0); true`,
          returnByValue: true
        },
        3000
      )
      quitInvoked = true
    } catch (error) {
      quitError = String(error?.message ?? error)
    }
  }
  let exitInfo = null
  if (quitInvoked) {
    exitInfo = await Promise.race([exitPromise, sleep(15_000).then(() => null)])
  }
  let quitDurationMs = exitInfo ? Date.now() - quitStart : null
  if (!exitInfo) {
    // fallback record: try terminating main only (still within isolation)
    child.kill('SIGTERM')
    exitInfo = await Promise.race([exitPromise, sleep(5000).then(() => null)])
  }
  scanLog()
  clearInterval(logTimer)
  cdp?.close()

  const snapAfter = async () => summarize(psSnapshot(), child.pid, appPath, realTmpRoot)
  await sleep(1200)
  const afterQuit = await snapAfter()
  const remainingOwned = ownedRows(psSnapshot(), child.pid, appPath, realTmpRoot)
  let cleanupKills = []
  if (remainingOwned.length) {
    for (const row of remainingOwned) {
      try {
        process.kill(row.pid, 'SIGTERM')
        cleanupKills.push({ pid: row.pid, signal: 'SIGTERM', command: row.command.slice(0, 300) })
      } catch {}
    }
    await sleep(1200)
    const still = ownedRows(psSnapshot(), child.pid, appPath, realTmpRoot)
    for (const row of still) {
      try {
        process.kill(row.pid, 'SIGKILL')
        cleanupKills.push({ pid: row.pid, signal: 'SIGKILL', command: row.command.slice(0, 300) })
      } catch {}
    }
    if (still.length) await sleep(500)
  }
  const afterCleanup = await snapAfter()
  const logPath = join(outDir, `isolated-run-${index}.log`)
  writeFileSync(logPath, `=== STDOUT ===\n${logs.stdout}\n=== STDERR ===\n${logs.stderr}\n`)
  try {
    rmSync(realTmpRoot, { recursive: true, force: true })
  } catch {}

  const events = Object.fromEntries(
    ['app-ready', 'window-created', 'ready-to-show', 'did-finish-load', 'renderer-startup-hydration-done', 'daemon-current-ready', 'daemon-init-done', 'services-initialized', 'desktop-startup-handshake'].map((k) => [k, milestones[k] ?? null])
  )
  const errorPatterns = [
    /Uncaught/i,
    /unhandled/i,
    /entry_missing/i,
    /UnhandledPromiseRejection/i,
    /A JavaScript error occurred/i,
    /FATAL/i,
    /cannot find module/i,
    /failed to verify/i,
    /hash mismatch/i,
    /checksum/i,
    /tavro-rust.*(not found|missing|invalid)/i
  ]
  const logMatches = []
  for (const line of `${logs.stdout}\n${logs.stderr}`.split('\n')) {
    if (errorPatterns.some((re) => re.test(line))) logMatches.push(line.slice(0, 500))
  }
  const result = {
    index,
    isolatedTmpRoot: realTmpRoot,
    appVersion: null,
    devtoolsPortReadyMs: portReadyMs,
    rendererReadyMs,
    domState,
    startupMilestonesMs: events,
    observedProcessTypes: Object.fromEntries([...observed.entries()].map(([k, v]) => [k, v])),
    observedSamples: Object.fromEntries([...observedSamples.entries()]),
    observedTavroSubcommands: [...seenTavroSubs],
    observedNodeKinds: [...seenNodeKinds],
    startupGitProcesses: [...gitSeen.values()],
    firstGitAtMs: gitSeen.size ? Math.min(...[...gitSeen.values()].map((g) => g.firstMs)) : null,
    gitAfterHydrationDeltaMs:
      gitSeen.size && milestones['renderer-startup-hydration-done'] !== undefined
        ? Math.min(...[...gitSeen.values()].map((g) => g.firstMs)) -
          milestones['renderer-startup-hydration-done']
        : null,
    steadyStateAt12s: steady1,
    steadyStateAt16s: steady2,
    rendererExceptions,
    rendererErrorLogs: rendererLogs,
    logErrorMatches: logMatches,
    screenshot: { path: screenshotPath, error: screenshotError },
    quit: {
      invoked: quitInvoked,
      error: quitError,
      exitCode: exitInfo?.code ?? null,
      exitSignal: exitInfo?.signal ?? null,
      exitAtMsSinceLaunch: exitInfo?.atMs ?? null,
      durationMs: quitDurationMs,
      reached: Boolean(exitInfo)
    },
    afterQuitRemaining: {
      processCount: afterQuit.processCount,
      totalRssMb: afterQuit.totalRssMb,
      groups: afterQuit.groups,
      gitCount: afterQuit.gitCount,
      nodeParcelWatcherCount: afterQuit.nodeParcelWatcherCount,
      nodeDaemonEntryCount: afterQuit.nodeDaemonEntryCount
    },
    cleanupKills,
    afterCleanupRemaining: {
      processCount: afterCleanup.processCount,
      groups: afterCleanup.groups
    },
    rawLogPath: logPath
  }
  return result
}

const results = []
for (let i = 1; i <= runs; i++) {
  results.push(await runOnce(i))
}
const summary = {
  generatedAt: new Date().toISOString(),
  appPath,
  runs: results,
  medians: (() => {
    const med = (arr) => {
      const v = arr.filter((x) => typeof x === 'number').sort((a, b) => a - b)
      if (!v.length) return null
      const mid = Math.floor(v.length / 2)
      return v.length % 2 ? v[mid] : Number(((v[mid - 1] + v[mid]) / 2).toFixed(1))
    }
    const picks = ['devtoolsPortReadyMs', 'rendererReadyMs']
    const out = {}
    for (const k of picks) out[k] = med(results.map((r) => r[k]))
    for (const ev of ['app-ready', 'window-created', 'ready-to-show', 'did-finish-load', 'renderer-startup-hydration-done', 'daemon-current-ready']) {
      out[ev] = med(results.map((r) => r.startupMilestonesMs[ev]))
    }
    return out
  })()
}
writeFileSync(join(outDir, 'isolated-verification.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify(summary.medians, null, 2))
for (const r of results) {
  console.log(
    `run ${r.index}: devtools=${r.devtoolsPortReadyMs} renderer=${r.rendererReadyMs} quit=${r.quit.exitCode}/${r.quit.durationMs}ms afterQuit=${r.afterQuitRemaining.processCount} afterCleanup=${r.afterCleanupRemaining.processCount} gitDuringStartup=${r.startupGitProcesses.length}`
  )
}
