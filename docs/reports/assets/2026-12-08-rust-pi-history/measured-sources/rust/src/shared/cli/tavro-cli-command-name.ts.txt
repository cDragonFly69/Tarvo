import { getAppEnvironment, hasAppEnvironment } from '../app-lifecycle/app-environment'

export function getTavroCliCommandNameForPlatform(platform: NodeJS.Platform): string {
  if (platform === 'linux') {
    return 'tavro-ide'
  }
  if (platform === 'win32') {
    return 'tavro.cmd'
  }
  return 'tavro'
}

/** The GNOME-conflict `tavro-ide` rename is desktop-only: SSH relays and headless Tavro servers put plain `tavro` on PATH. */
export function skipsLinuxTavroCliRename(isRemote: boolean | undefined): boolean {
  if (isRemote) {
    return true
  }
  // Only a headless server publishes its own launcher; Windows ones (WSL launches) keep the rename.
  const launcher = hasAppEnvironment() ? getAppEnvironment().getCliLauncherPath?.() : null
  return launcher?.endsWith('/tavro') ?? false
}
