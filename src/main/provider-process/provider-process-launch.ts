import type { CaptureChannelKey } from '../network/managed/capture-channels'
import { removeAppImageRuntimeEnv } from '../pty/shell-startup/appimage-terminal-env'

export type ProviderProcessLaunch = {
  command: string
  args: string[]
  /** SDKs can run a provider through a runtime or a renamed executable. */
  captureChannel?: CaptureChannelKey
  /** Workspace directory used by the provider process itself. */
  cwd?: string
  /** Overlay on the inherited environment. */
  env?: Record<string, string>
  /** Keys stripped after the overlay. */
  envToDelete?: readonly string[]
}

export function resolveProviderChildEnv(
  launch: Pick<ProviderProcessLaunch, 'env' | 'envToDelete'>,
  baseEnv: NodeJS.ProcessEnv
): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = { ...baseEnv, ...launch.env }
  removeAppImageRuntimeEnv(childEnv)
  for (const key of launch.envToDelete ?? []) {
    delete childEnv[key]
  }
  return childEnv
}
