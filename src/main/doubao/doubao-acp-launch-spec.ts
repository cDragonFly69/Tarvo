import { access } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { DOUBAO_CURRENT_MODEL } from '../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-doubao'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'

export function doubaoLaunchPaths(appPath: string, packaged: boolean) {
  return {
    entry: join(packaged ? `${appPath}.unpacked` : appPath, 'out/main/doubao-acp-entry.js'),
    helper: packaged
      ? join(dirname(appPath), '../MacOS/tavro-doubao-bridge')
      : join(appPath, 'native/doubao-macos/.build/release/tavro-doubao-bridge')
  }
}

export const DOUBAO_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'doubao',
  command: 'dravion-doubao-acp',
  supportedPlatforms: ['darwin'],
  resolveCommand: async () => {
    const app = getAppEnvironment()
    const paths = doubaoLaunchPaths(app.getAppPath(), app.isPackaged())
    const available =
      process.platform === 'darwin' &&
      (
        await Promise.all(
          [paths.entry, paths.helper].map((path) =>
            access(path).then(
              () => true,
              () => false
            )
          )
        )
      ).every(Boolean)
    if (!available) {
      return { command: 'dravion-doubao-acp', prefixArgs: [] }
    }
    return {
      command: process.execPath,
      prefixArgs: [paths.entry],
      env: { ELECTRON_RUN_AS_NODE: '1', DRAVION_DOUBAO_HELPER: paths.helper },
      version: '1.0.0'
    }
  },
  args: () => [],
  env: {},
  dialect: { clientCapabilities: { elicitation: { form: {} } } },
  loginCommand: [],
  // Every profile controls the same desktop app, so its pending turn and lock share one home.
  account: directoryAccountBinding('DRAVION_DOUBAO_HOME', (home) =>
    join(home, '.dravion', 'doubao')
  ),
  installDirectories: () => [],
  modelDiscovery: {
    kind: 'initialize',
    listingNamesConfiguredModel: true,
    read: async () => [DOUBAO_CURRENT_MODEL]
  },
  botToolsOff: '豆包客户端仅处理聊天文本，不能读取项目文件或调用 Tavro 工具。',
  instructions: {
    eachStart: true,
    launch: async ({ text }) => ({
      sessionMeta: { dravionInstructions: text },
      sessionMetaOnReopen: true
    })
  },
  transcriptImport: null,
  sessionHistory: {
    rowAgents: [],
    rowSessionId: (link) => link.handle.nativeId,
    parseResumeArgs: () => null
  },
  keepsEverySession: true
}
