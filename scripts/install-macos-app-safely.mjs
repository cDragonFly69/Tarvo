#!/usr/bin/env node
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
export const DEFAULT_APP_PATH = '/Applications/Tavro.app'
export const DEFAULT_STAGING_DIR = path.join(os.homedir(), 'Applications', 'Tavro-Staging.app')

export function parseInstallerArgs(argv) {
  const args = {
    source: undefined,
    appPath: DEFAULT_APP_PATH,
    stagingDir: DEFAULT_STAGING_DIR,
    applyStaged: false,
    relaunch: false,
    timeoutMs: 30_000
  }
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i]
    if (value === '--apply-staged') {
      args.applyStaged = true
    } else if (value === '--relaunch') {
      args.relaunch = true
    } else if (value === '--source') {
      args.source = argv[++i]
    } else if (value === '--app-path') {
      args.appPath = argv[++i]
    } else if (value === '--staging-dir') {
      args.stagingDir = argv[++i]
    } else if (value === '--timeout-ms') {
      args.timeoutMs = Number(argv[++i])
    }
  }
  return args
}

export function isTavroProcessCommand(command, appPath = DEFAULT_APP_PATH) {
  if (typeof command !== 'string') {
    return false
  }
  const normalized = command.replaceAll('\\', '/')
  return (
    normalized.includes(`${appPath.replaceAll('\\', '/')}/Contents/MacOS/`) ||
    normalized.includes('Tavro.app/Contents/MacOS/Tavro')
  )
}

export function hasRunningTavroProcess(
  processRows,
  appPath = DEFAULT_APP_PATH,
  selfPid = process.pid
) {
  return processRows.some(
    (row) => Number(row.pid) !== selfPid && isTavroProcessCommand(row.command, appPath)
  )
}

export function atomicReplacementPlan({ source, appPath, stagingDir, running }) {
  if (!source) {
    throw new Error('Missing source app bundle; pass --source <path>')
  }
  if (running) {
    return { mode: 'staged', source, stagingDir, target: stagingDir }
  }
  return { mode: 'replace', source, target: appPath }
}

async function copyBundle(source, target) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  const temporary = `${target}.tmp-${process.pid}-${Date.now()}`
  await fs.rm(temporary, { recursive: true, force: true })
  await fs.cp(source, temporary, { recursive: true, errorOnExist: true })
  const backup = `${target}.previous-${process.pid}-${Date.now()}`
  let movedExisting = false
  try {
    await fs.rename(target, backup)
    movedExisting = true
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw error
    }
  }
  try {
    await fs.rename(temporary, target)
  } catch (error) {
    if (movedExisting) {
      await fs.rename(backup, target)
    }
    throw error
  }
  if (movedExisting) {
    await fs.rm(backup, { recursive: true, force: true })
  }
}

async function readRunningProcesses(appPath) {
  try {
    const { stdout } = await execFileAsync('ps', ['-axo', 'pid=,command='])
    return stdout
      .split('\n')
      .map((line) => {
        const match = line.trim().match(/^(\d+)\s+(.*)$/)
        return match ? { pid: Number(match[1]), command: match[2] } : null
      })
      .filter(Boolean)
      .filter((row) => isTavroProcessCommand(row.command, appPath))
  } catch {
    return []
  }
}

async function waitForExit(appPath, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!(await readRunningProcesses(appPath)).length) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Tavro did not exit within ${timeoutMs}ms`)
}

async function requestQuit(appPath) {
  await execFileAsync('osascript', [
    '-e',
    `tell application "${path.basename(appPath, '.app')}" to quit`
  ])
}

export async function installSafely(options, dependencies = {}) {
  const deps = {
    copyBundle,
    readRunningProcesses,
    waitForExit,
    requestQuit,
    open: (target) => execFileAsync('open', ['-a', target]),
    ...dependencies
  }
  const config = {
    appPath: DEFAULT_APP_PATH,
    stagingDir: DEFAULT_STAGING_DIR,
    timeoutMs: 30_000,
    ...options
  }
  if (config.applyStaged || config.relaunch) {
    const staged = config.source ?? config.stagingDir
    if (!(await fs.stat(staged).catch(() => null))) {
      throw new Error(`Missing staged app bundle: ${staged}`)
    }
    if ((await deps.readRunningProcesses(config.appPath)).length) {
      await deps.requestQuit(config.appPath)
    }
    await deps.waitForExit(config.appPath, config.timeoutMs)
    await deps.copyBundle(staged, config.appPath)
    if (config.relaunch) {
      await deps.open(config.appPath)
    }
    return { status: 'replaced-and-relaunched', source: staged, target: config.appPath }
  }
  const running = (await deps.readRunningProcesses(config.appPath)).length > 0
  const plan = atomicReplacementPlan({ ...config, running })
  await deps.copyBundle(plan.source, plan.target)
  const result = running
    ? {
        status: 'staged-awaiting-exit',
        source: plan.source,
        stagingDir: plan.target,
        message: '已暂存，等待退出后原子切换'
      }
    : { status: 'replaced', source: plan.source, target: plan.target }
  return result
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const result = await installSafely(parseInstallerArgs(process.argv.slice(2)))
    console.log(JSON.stringify(result))
  } catch (error) {
    console.error(
      JSON.stringify({
        status: 'error',
        error: error instanceof Error ? error.message : String(error)
      })
    )
    process.exitCode = 1
  }
}
