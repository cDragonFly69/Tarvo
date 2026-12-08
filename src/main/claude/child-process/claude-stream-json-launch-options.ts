import { withCcSwitchClaudeLaunch } from '../../cc-switch/cc-switch-claude-launch'
import { createCcSwitchClaudeSettings } from '../../cc-switch/cc-switch-claude-settings'
import { managedClaudeEnvironment } from '../../network/managed/claude-network-environment'
import type { ClaudeStreamJsonLaunch } from '../claude-stream-json-connection'
import { withoutRejectedClaudeApiKey } from '../configuration/claude-rejected-api-key'
import { withoutInheritedClaudeConfigDir } from '../structured/launch/claude-config-dir-pin'
import type { ClaudeStructuredSdkOptions } from '../structured/launch/claude-structured-launch-resolution'
import { buildClaudeChildProcessEnv } from './claude-child-process-environment'

export async function resolveClaudeStreamJsonLaunchOptions(
  launch: ClaudeStreamJsonLaunch
): Promise<{
  options: ClaudeStructuredSdkOptions
  env: Record<string, string>
  prefixArgs?: readonly string[]
  dispose?: () => Promise<void>
}> {
  // Always scrub ambient auth; only the launch environment may pin CLAUDE_CONFIG_DIR.
  const env = await withoutRejectedClaudeApiKey(
    buildClaudeChildProcessEnv(launch.env, {
      inheritedEnv: withoutInheritedClaudeConfigDir(process.env),
      envToDelete: launch.envToDelete
    })
  )
  const settingsArg = launch.options.extraArgs?.settings
  const launchSettings = {
    cwd: launch.cwd,
    args: settingsArg
      ? [...(launch.prefixArgs ?? []), '--settings', settingsArg]
      : launch.prefixArgs,
    settings: launch.options.settings
  }
  const providerEnv = launch.ccSwitch
    ? await withCcSwitchClaudeLaunch(env, launch.ccSwitch, launchSettings)
    : env
  const networkEnv = await managedClaudeEnvironment(providerEnv, launchSettings)
  if (!launch.ccSwitch) {
    return { options: launch.options, env: networkEnv, prefixArgs: launch.prefixArgs }
  }
  const routeSettings = await createCcSwitchClaudeSettings({
    env: providerEnv,
    ...launchSettings,
    official: launch.ccSwitch.source === 'official'
  })
  const { model: _model, settings: _settings, ...otherArgs } = launch.options.extraArgs ?? {}
  return {
    options: {
      ...launch.options,
      model: launch.ccSwitch.route.model,
      settings: routeSettings.path,
      extraArgs: otherArgs
    },
    env: networkEnv,
    prefixArgs: launch.prefixArgs?.filter(
      (arg, index, args) =>
        arg !== '--settings' && !arg.startsWith('--settings=') && args[index - 1] !== '--settings'
    ),
    dispose: routeSettings.dispose
  }
}
