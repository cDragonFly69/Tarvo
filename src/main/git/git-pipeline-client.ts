import { spawnProcess } from '@tavro/process-host'
import type { ChildProcess } from 'node:child_process'
import type { GitPipelineRustSnapshot } from '../../shared/git/pipeline/git-pipeline-types'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'

const PIPELINE_TIMEOUT_MS = 20_000
const MAX_STDOUT_BYTES = 4 * 1024 * 1024

type PipelineEnvelope = {
  ok?: boolean
  error?: string
  snapshot?: GitPipelineRustSnapshot
}

function isSnapshot(value: unknown): value is GitPipelineRustSnapshot {
  if (!value || typeof value !== 'object') {
    return false
  }
  const snapshot = value as Partial<GitPipelineRustSnapshot>
  return (
    typeof snapshot.branch === 'string' &&
    typeof snapshot.uncommittedFiles === 'number' &&
    typeof snapshot.insertions === 'number' &&
    typeof snapshot.deletions === 'number' &&
    typeof snapshot.unpushedCommits === 'number' &&
    typeof snapshot.behindCommits === 'number' &&
    Array.isArray(snapshot.changes) &&
    Array.isArray(snapshot.commits)
  )
}

export function readGitPipelineSnapshot(
  worktreePath: string,
  changeLimit = 8,
  commitLimit = 12
): Promise<GitPipelineRustSnapshot> {
  const child: ChildProcess = spawnProcess({
    program: resolveRustRuntimePath(),
    args: [
      'workspace-git-pipeline',
      '--worktree',
      worktreePath,
      '--change-limit',
      String(changeLimit),
      '--commit-limit',
      String(commitLimit)
    ],
    stdio: ['ignore', 'pipe', 'pipe']
  })
  if (!child.stdout || !child.stderr) {
    child.kill()
    return Promise.reject(new Error('Git pipeline snapshot could not capture output.'))
  }
  const stdoutStream = child.stdout
  const stderrStream = child.stderr

  return new Promise((resolve, reject) => {
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let stdoutBytes = 0
    let settled = false
    const finish = (error: Error | null, snapshot?: GitPipelineRustSnapshot): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      if (error || !snapshot) {
        reject(error ?? new Error('Git pipeline snapshot was empty.'))
        return
      }
      resolve(snapshot)
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(new Error('Git pipeline snapshot timed out.'))
    }, PIPELINE_TIMEOUT_MS)

    stdoutStream.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_STDOUT_BYTES) {
        child.kill()
        finish(new Error('Git pipeline snapshot was too large.'))
        return
      }
      stdout.push(chunk)
    })
    stderrStream.on('data', (chunk: Buffer) => {
      if (stderr.reduce((sum, part) => sum + part.length, 0) < 16_384) {
        stderr.push(chunk)
      }
    })
    child.on('error', (error: Error) => {
      finish(new Error(`Git pipeline snapshot failed to start: ${error.message}`))
    })
    child.on('close', (code) => {
      const raw = Buffer.concat(stdout).toString('utf8').trim()
      const detail = Buffer.concat(stderr).toString('utf8').trim()
      let parsed: PipelineEnvelope | null = null
      try {
        parsed = raw ? (JSON.parse(raw) as PipelineEnvelope) : null
      } catch {
        parsed = null
      }
      if (parsed?.ok === true && isSnapshot(parsed.snapshot)) {
        finish(null, parsed.snapshot)
        return
      }
      const message =
        parsed?.error ||
        detail ||
        (code === 0
          ? 'Git pipeline snapshot was empty.'
          : `Git pipeline snapshot failed (${code}).`)
      finish(new Error(message))
    })
  })
}
