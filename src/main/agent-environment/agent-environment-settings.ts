import { runProcess } from '@tavro/process-host'
import type { AgentEnvironmentSettingsSection } from '../../shared/agent-environment/agent-environment-types'

const SETTINGS_URLS: Record<AgentEnvironmentSettingsSection, string> = {
  location: 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices',
  network: 'x-apple.systempreferences:com.apple.Network-Settings.extension',
  timezone: 'x-apple.systempreferences:com.apple.Date-Time-Settings.extension',
  region: 'x-apple.systempreferences:com.apple.Localization-Settings.extension',
  language: 'x-apple.systempreferences:com.apple.Localization-Settings.extension'
}

type SettingsDependencies = {
  platform: NodeJS.Platform
  run: (
    request: Parameters<typeof runProcess>[0]
  ) => Promise<
    Pick<Awaited<ReturnType<typeof runProcess>>, 'code' | 'timedOut' | 'outputTruncated'>
  >
}

export async function openAgentEnvironmentSettings(
  section: AgentEnvironmentSettingsSection,
  dependencies: SettingsDependencies = { platform: process.platform, run: runProcess }
): Promise<void> {
  if (dependencies.platform !== 'darwin') {
    throw new Error('Opening environment system settings is supported only on macOS hosts.')
  }
  if (!Object.hasOwn(SETTINGS_URLS, section)) {
    throw new Error('Unsupported environment settings section.')
  }
  // Fixed executable and destinations: renderer input selects a section, never a command or URL.
  const result = await dependencies.run({
    program: '/usr/bin/open',
    args: [SETTINGS_URLS[section]],
    timeoutMs: 10_000,
    maxOutputBytes: 4096,
    killOnOutputLimit: true
  })
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    throw new Error('Could not open system settings on this host.')
  }
}
