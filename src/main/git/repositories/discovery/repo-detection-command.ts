import { readFileSync, realpath, realpathSync, statSync, type Stats } from 'node:fs'
import { readFile, realpath as realpathAsync, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { gitExecFileSync } from '../../command-runner/git-exec-file-sync'

type GitRepoCommand =
  | { kind: 'git'; args: string[]; cwd: string }
  | { kind: 'stat' | 'read' | 'realpath' | 'native-realpath'; path: string }
export type GitRepoCommands<T> = Generator<GitRepoCommand, T, string | Stats>

const nativeRealpath = promisify(realpath.native)

export function* gitRepoOutput(args: string[], options: { cwd: string }): GitRepoCommands<string> {
  return yield* textResult({ kind: 'git', args, cwd: options.cwd })
}

export function* gitRepoStat(path: string): GitRepoCommands<Stats> {
  const result = yield { kind: 'stat', path }
  if (typeof result === 'string') {
    throw new TypeError('Git repository stat returned text')
  }
  return result
}

export function* gitRepoRead(path: string): GitRepoCommands<string> {
  return yield* textResult({ kind: 'read', path })
}

export function* gitRepoNativeRealpath(path: string): GitRepoCommands<string> {
  return yield* textResult({ kind: 'native-realpath', path })
}

export function* gitRepoRealpath(path: string): GitRepoCommands<string | null> {
  try {
    return yield* gitRepoNativeRealpath(path)
  } catch {
    try {
      return yield* textResult({ kind: 'realpath', path })
    } catch {
      return null
    }
  }
}

function* textResult(command: GitRepoCommand): GitRepoCommands<string> {
  const result = yield command
  if (typeof result !== 'string') {
    throw new TypeError('Git repository text read returned file metadata')
  }
  return result
}

// One decision tree keeps Git failures and marker fallbacks identical across both callers.
export async function runGitRepoCommands<T>(commands: GitRepoCommands<T>): Promise<T> {
  let step = commands.next()
  while (!step.done) {
    const command = step.value
    try {
      switch (command.kind) {
        case 'git': {
          const { stdout } = await gitExecFileAsync(command.args, {
            cwd: command.cwd,
            // Host Git on purpose: read-only detection of whether and where a folder is a repo.
            hostGit: true,
            timeout: 15_000
          })
          step = commands.next(stdout)
          break
        }
        case 'stat':
          step = commands.next(await stat(command.path))
          break
        case 'read':
          step = commands.next(await readFile(command.path, 'utf8'))
          break
        case 'realpath':
          step = commands.next(await realpathAsync(command.path))
          break
        case 'native-realpath':
          step = commands.next(await nativeRealpath(command.path))
          break
      }
    } catch (error) {
      step = commands.throw(error)
    }
  }
  return step.value
}

export function runGitRepoCommandsSync<T>(commands: GitRepoCommands<T>): T {
  let step = commands.next()
  while (!step.done) {
    const command = step.value
    try {
      switch (command.kind) {
        case 'git':
          // Host Git on purpose: read-only detection of whether and where a folder is a repo.
          step = commands.next(gitExecFileSync(command.args, { cwd: command.cwd, hostGit: true }))
          break
        case 'stat':
          step = commands.next(statSync(command.path))
          break
        case 'read':
          step = commands.next(readFileSync(command.path, 'utf8'))
          break
        case 'realpath':
          step = commands.next(realpathSync(command.path))
          break
        case 'native-realpath':
          step = commands.next(realpathSync.native(command.path))
          break
      }
    } catch (error) {
      step = commands.throw(error)
    }
  }
  return step.value
}
