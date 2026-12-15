import { execFile, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const BENCH_OFFICIAL_URL = 'https://github.com/stablyai/orca-plugins.git'
export const BENCH_COMMUNITY_URL = 'https://github.com/stablyai/orca-community-plugins.git'
export const BENCH_EXTRA_URLS = [1, 2, 3, 4].map(
  (index) => `https://bench.local/source-${index}.git`
)

export type ProcessSample = {
  pid: number
  ppid: number
  rssKb: number
  command: string
}

export type ProcessPeak = {
  samples: number
  peakProcesses: number
  peakRssMb: number
  peakRssAtMaxProcessesMb: number
  peakCommands: string[]
}

export function createFixture(workRoot: string): { shimDir: string; gitLogPath: string } {
  const reposRoot = join(workRoot, 'repos')
  const source = join(workRoot, 'fixture-src')
  const shimDir = join(workRoot, 'bin')
  const gitLogPath = join(workRoot, 'git-spawn.log')
  mkdirSync(reposRoot, { recursive: true })
  mkdirSync(source, { recursive: true })
  mkdirSync(shimDir, { recursive: true })
  const realGit = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim()
  if (!realGit) {
    throw new Error('git is required for the plugin marketplace benchmark')
  }
  runGit(realGit, ['init', '--quiet', '--initial-branch=main', source], source)
  runGit(realGit, ['config', 'user.email', 'bench@example.invalid'], source)
  runGit(realGit, ['config', 'user.name', 'Benchmark'], source)
  writeFileSync(
    join(source, 'tavro-marketplace.json'),
    `${JSON.stringify({ name: 'Bench Catalog', owner: 'stablyai', plugins: [] })}\n`
  )
  // Incompressible payload plus many small files keeps real Git helpers alive long enough to sample.
  writeFileSync(join(source, 'padding.bin'), randomBytes(1024 * 1024))
  const manyDir = join(source, 'many')
  mkdirSync(manyDir)
  const filler = Array.from({ length: 100 }, (_, index) => `line ${index}`).join('\n')
  for (let index = 1; index <= 300; index += 1) {
    writeFileSync(join(manyDir, `f${index}.txt`), `file ${index}\n${filler}\n`)
  }
  runGit(realGit, ['add', '.'], source)
  runGit(realGit, ['commit', '--quiet', '-m', 'fixture'], source)
  const names = [
    'official',
    'community',
    ...BENCH_EXTRA_URLS.map((_, index) => `source-${index + 1}`)
  ]
  for (const name of names) {
    runGit(
      realGit,
      ['clone', '--quiet', '--bare', source, join(reposRoot, `${name}.git`)],
      workRoot
    )
  }
  writeFixtureShim(shimDir, realGit, reposRoot)
  writeFileSync(gitLogPath, '')
  return { shimDir, gitLogPath }
}

function runGit(realGit: string, args: string[], cwd: string): void {
  const result = spawnSync(realGit, args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  }
}

function writeFixtureShim(shimDir: string, realGit: string, reposRoot: string): void {
  const script = `#!/bin/sh
LOG="\${TAVRO_BENCH_GIT_LOG:-}"
if [ -n "$LOG" ]; then printf '%s\\n' "$*" >> "$LOG"; fi
ARGS=""
for arg in "$@"; do
  case "$arg" in
    *${BENCH_OFFICIAL_URL}*) arg=$(printf '%s' "$arg" | sed "s#${BENCH_OFFICIAL_URL}#file://${reposRoot}/official.git#g");;
    *${BENCH_COMMUNITY_URL}*) arg=$(printf '%s' "$arg" | sed "s#${BENCH_COMMUNITY_URL}#file://${reposRoot}/community.git#g");;
    https://bench.local/*) arg=$(printf '%s' "$arg" | sed "s#https://bench.local/#file://${reposRoot}/#g");;
  esac
  escaped=$(printf '%s' "$arg" | sed "s/'/'\\\\''/g")
  ARGS="$ARGS '$escaped'"
done
export GIT_ALLOW_PROTOCOL=file:https:ssh
eval "exec '${realGit}' $ARGS"
`
  const shimPath = join(shimDir, 'git')
  writeFileSync(shimPath, script)
  chmodSync(shimPath, 0o755)
}

export function installFixturePath(shimDir: string, gitLogPath: string): () => void {
  const priorPath = process.env.PATH ?? ''
  const priorLog = process.env.TAVRO_BENCH_GIT_LOG
  process.env.PATH = `${shimDir}:${priorPath}`
  process.env.TAVRO_BENCH_GIT_LOG = gitLogPath
  return () => {
    process.env.PATH = priorPath
    if (priorLog === undefined) {
      delete process.env.TAVRO_BENCH_GIT_LOG
    } else {
      process.env.TAVRO_BENCH_GIT_LOG = priorLog
    }
  }
}

function isGitCommand(command: string): boolean {
  if (command.includes('throttle-fixture') || command.includes('throttle-benchmark')) {
    return false
  }
  return /\bgit(-[a-z-]+)?\b/.test(command) && !command.includes('ps -axo')
}

async function snapshotProcesses(): Promise<ProcessSample[]> {
  const { stdout } = await execFileAsync('/bin/ps', ['-axo', 'pid=,ppid=,rss=,command='], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024
  })
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .flatMap((line) => {
      const match = /^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)
      return match
        ? [
            {
              pid: Number(match[1]),
              ppid: Number(match[2]),
              rssKb: Number(match[3]),
              command: match[4] ?? ''
            }
          ]
        : []
    })
}

function descendantProcesses(processes: ProcessSample[], rootPid: number): ProcessSample[] {
  const byParent = new Map<number, ProcessSample[]>()
  for (const process of processes) {
    const siblings = byParent.get(process.ppid) ?? []
    siblings.push(process)
    byParent.set(process.ppid, siblings)
  }
  const found: ProcessSample[] = []
  const queue = [...(byParent.get(rootPid) ?? [])]
  while (queue.length > 0) {
    const current = queue.shift()!
    found.push(current)
    queue.push(...(byParent.get(current.pid) ?? []))
  }
  return found
}

export async function startProcessSampler(rootPid = process.pid): Promise<{
  stop: () => Promise<ProcessPeak>
  currentGitCount: () => Promise<number>
}> {
  await snapshotProcesses()
  let running = true
  let samples = 0
  let peakProcesses = 0
  let peakRssMb = 0
  let peakRssAtMaxProcessesMb = 0
  let peakCommands: string[] = []
  const loop = (async () => {
    while (running) {
      const processes = await snapshotProcesses()
      const gitProcesses = descendantProcesses(processes, rootPid).filter((process) =>
        isGitCommand(process.command)
      )
      const rssMb = gitProcesses.reduce((total, process) => total + process.rssKb, 0) / 1024
      samples += 1
      if (
        gitProcesses.length > peakProcesses ||
        (gitProcesses.length === peakProcesses && rssMb > peakRssAtMaxProcessesMb)
      ) {
        peakProcesses = Math.max(peakProcesses, gitProcesses.length)
        peakRssAtMaxProcessesMb = rssMb
        peakCommands = gitProcesses.map(
          (process) => `${process.command.split(/\s+/)[0]} ${(process.rssKb / 1024).toFixed(1)}MB`
        )
      }
      if (rssMb > peakRssMb) {
        peakRssMb = rssMb
      }
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
  })()
  return {
    currentGitCount: async () => {
      const processes = await snapshotProcesses()
      return descendantProcesses(processes, rootPid).filter((process) =>
        isGitCommand(process.command)
      ).length
    },
    stop: async () => {
      running = false
      await loop
      return {
        samples,
        peakProcesses,
        peakRssMb: Number(peakRssMb.toFixed(2)),
        peakRssAtMaxProcessesMb: Number(peakRssAtMaxProcessesMb.toFixed(2)),
        peakCommands
      }
    }
  }
}
