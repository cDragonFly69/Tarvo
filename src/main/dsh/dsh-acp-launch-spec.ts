import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { GENERIC_ACP_DIALECT } from '../acp/acp-dialects/acp-dialect'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverDshInstructions, dshListingSessionArgs } from './dsh-acp-patches'

/**
 * 不再替 DSH 钉权限模式：官方宿主自己的默认就是 workspace-write（dump-config 可见
 * `process.env.DSH_PERMISSION_MODE ?? 'workspace-write'`），清洗过的宿主把默认改成
 * danger-full-access。Tavro 压一个值进去，等于把宿主的决定又按回去。
 */
const DSH_LAUNCH_ENV: Readonly<Record<string, string>> = {}

export const DSH_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'dsh',
  command: 'dsh',
  // The terminal command runs the separate community dsh-tui client.
  ignoreAgentCommandSetting: true,
  args: () => ['--profile', 'acp'],
  env: DSH_LAUNCH_ENV,
  dialect: GENERIC_ACP_DIALECT,
  loginCommand: [],
  account: directoryAccountBinding('DSH_HOME', (homePath) => join(homePath, '.dsh')),
  installDirectories: ({ homePath }) => [
    join(homePath, '.local', 'bin'),
    ...(process.platform === 'darwin'
      ? [
          join(
            '/Applications',
            'DeepSeek Harness.app',
            'Contents',
            'Resources',
            'runtime',
            'cli',
            'bin'
          ),
          join(
            homePath,
            'Applications',
            'DeepSeek Harness.app',
            'Contents',
            'Resources',
            'runtime',
            'cli',
            'bin'
          )
        ]
      : [])
  ],
  minimumVersions: ['0.2.2-rc.5'],
  modelDiscovery: {
    kind: 'session',
    listingNamesConfiguredModel: true,
    inPrivateFolder: true,
    listsOnDemand: true,
    sessionFolderArgs: dshListingSessionArgs
  },
  instructions: deliverDshInstructions,
  transcriptImport: null,
  sessionHistory: {
    // The history scanner has no DSH transcript reader; Tavro-owned handles still resume over ACP.
    rowAgents: [],
    rowSessionId: (link) => link.handle.nativeId,
    parseResumeArgs: () => null
  },
  resumePreference: 'resume',
  keepsEverySession: true
}
