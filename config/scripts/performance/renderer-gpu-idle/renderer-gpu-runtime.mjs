import { execFileSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'

export const ROOT = path.resolve(import.meta.dirname, '../../../..')

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function buildAppIfNeeded(skipBuild) {
  const mainPath = path.join(ROOT, 'out', 'main', 'index.js')
  if (skipBuild) {
    if (!existsSync(mainPath)) {
      throw new Error(`--skip-build requested, but ${mainPath} does not exist`)
    }
    return mainPath
  }
  console.log('[renderer-gpu-idle] building Electron app with electron-vite --mode e2e')
  execFileSync(
    process.execPath,
    [
      path.join(
        ROOT,
        'config',
        'scripts',
        'desktop-build',
        'execution',
        'run-electron-vite-build.mjs'
      ),
      '--mode',
      'e2e'
    ],
    {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, VITE_EXPOSE_STORE: 'true' }
    }
  )
  if (!existsSync(mainPath)) {
    throw new Error(`Electron build did not produce ${mainPath}`)
  }
  return mainPath
}

export function readProcessRows() {
  const stdout = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    maxBuffer: 20 * 1024 * 1024
  })
  const rows = []
  for (const raw of stdout.split('\n')) {
    const line = raw.trim()
    if (!line) {
      continue
    }
    const match = line.match(/^(\d+)\s+(\d+)\s+(.+)$/)
    if (match) {
      rows.push({ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] })
    }
  }
  return rows
}

export function descendantPids(rootPid) {
  const rows = readProcessRows()
  const children = new Map()
  for (const row of rows) {
    const list = children.get(row.ppid) ?? []
    list.push(row.pid)
    children.set(row.ppid, list)
  }
  const result = new Set()
  const stack = [rootPid]
  while (stack.length > 0) {
    const pid = stack.pop()
    if (result.has(pid)) {
      continue
    }
    result.add(pid)
    for (const child of children.get(pid) ?? []) {
      stack.push(child)
    }
  }
  return result
}

export function killProcessesForProfile(userDataDir, pids) {
  const all = new Set(pids)
  try {
    for (const row of readProcessRows()) {
      if (row.command.includes(userDataDir)) {
        all.add(row.pid)
      }
    }
  } catch {
    // Best-effort cleanup.
  }
  all.delete(process.pid)
  for (const pid of all) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
  }
}

export function safeRemove(target) {
  try {
    rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  } catch {
    // Cleanup is best-effort; the OS temp cleaner reaps a stubborn profile directory.
  }
}
