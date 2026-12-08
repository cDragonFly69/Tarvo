import { createProfileStateStoreForStartup } from '../../persistence/profile-state/startup/profile-state-startup-authority'
import type { ProfileStateStoreFactoryResult } from '../../persistence/profile-state/startup/profile-state-store-factory'
import { initializeActiveTavroProfile } from '../../tavro-profiles/profile-index-store'
import { initializeTeamCapabilities } from '../../tavro-profiles/cloud-auth/initialize-team-capabilities'
import { initTavroProfilePaths } from '../../tavro-profiles/profile-storage-paths'
import { initSshHostKeyStoreFile } from '../../ssh/host-keys/ssh-host-key-store'
import { initTavrodHeldFenceTokenFile } from '../../managed-server/activation/tavrod-held-fence-tokens'
import { emitTavrodProfileStateAuthoritySelected } from './tavrod-profile-state-telemetry'
import { isWslHostTavrodProcess } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import { recordTavrodServedProfile } from '../tavrod-served-profile'

/** WSL hosts are held to a per-distro memory budget; the idle writer thread costs ~13-15 MB. */
export const WSL_HOST_PROFILE_WRITER_IDLE_STOP_MS = 60_000

/** SSH hosts and the desktop keep their writer thread running. */
export function tavrodProfileWriterIdleStopMs(
  isWslHost: () => boolean = isWslHostTavrodProcess
): number | undefined {
  return isWslHost() ? WSL_HOST_PROFILE_WRITER_IDLE_STOP_MS : undefined
}

type TavrodProfileStateStartup = {
  store: ProfileStateStoreFactoryResult['store']
  authority: {
    backend: ProfileStateStoreFactoryResult['backend']
    classification: ProfileStateStoreFactoryResult['classification']
    authority_mode: 'sqlite-established'
    runtime: 'tavrod'
    migrated: boolean
  }
}

export async function createTavrodProfileStateStartup(
  userDataPath: string
): Promise<TavrodProfileStateStartup> {
  initTavroProfilePaths()
  const profile = await initializeActiveTavroProfile(userDataPath)
  await initializeTeamCapabilities(userDataPath, profile.profile)
  // Real persistence avoids falsely empty RPCs; headless authority keeps automations owned by this host.
  const result = await createProfileStateStoreForStartup({
    userDataPath,
    dataFile: profile.dataFile,
    databaseFile: profile.stateDatabaseFile,
    profileId: profile.profile.id,
    runtime: 'tavrod',
    storageAuthority: 'runtime',
    writerIdleStopMs: tavrodProfileWriterIdleStopMs()
  })
  const authority = {
    backend: result.backend,
    classification: result.classification,
    authority_mode: 'sqlite-established' as const,
    runtime: 'tavrod' as const,
    migrated: result.migrated
  }
  try {
    initSshHostKeyStoreFile(profile.dataFile)
    initTavrodHeldFenceTokenFile(profile.dataFile)
    emitTavrodProfileStateAuthoritySelected(authority)
    recordTavrodServedProfile(profile.profile.id)
    return { store: result.store, authority }
  } catch (error) {
    try {
      await result.store.freezeWritesAsync()
    } catch (closeError) {
      console.error(
        '[persistence] Failed to close profile persistence after startup failure:',
        closeError
      )
    }
    throw error
  }
}
