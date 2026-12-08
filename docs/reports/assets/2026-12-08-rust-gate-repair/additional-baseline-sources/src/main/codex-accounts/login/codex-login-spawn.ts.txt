import {
  buildWindowsHostInteractiveLoginSpawn,
  type WindowsHostInteractiveLoginSpawn
} from '../../providers/shell-launch/windows/windows-interactive-login-spawn'
import { withCliRuntimeOnPath } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { getSpawnArgsForWindows } from '../../../shared/shell/launch/windows-batch-spawn'
import { resolveCodexCommand } from '../../codex-cli/command'
import {
  buildCodexOAuthLoginArgs,
  codexOAuthLoginEnvironment
} from '../../codex-cli/codex-oauth-login'

export function createHostCodexLoginSpawn(
  managedHomePath: string,
  deviceAuth: boolean
): {
  command: string
  args: string[]
  env: NodeJS.ProcessEnv
  codexCommand: string
  interactiveLogin: WindowsHostInteractiveLoginSpawn | null
} {
  const codexCommand = resolveCodexCommand()
  const loginArgs = buildCodexOAuthLoginArgs(deviceAuth)
  // Windows login needs a console to read paste-code and device-auth prompts.
  const interactiveLogin =
    process.platform === 'win32'
      ? buildWindowsHostInteractiveLoginSpawn(codexCommand, loginArgs)
      : null
  const { spawnCmd, spawnArgs } = interactiveLogin
    ? { spawnCmd: interactiveLogin.command, spawnArgs: interactiveLogin.args }
    : getSpawnArgsForWindows(codexCommand, loginArgs)
  return {
    command: spawnCmd,
    args: spawnArgs,
    env: withCliRuntimeOnPath(codexCommand, {
      ...codexOAuthLoginEnvironment(process.env),
      CODEX_HOME: managedHomePath
    }),
    codexCommand,
    interactiveLogin
  }
}
