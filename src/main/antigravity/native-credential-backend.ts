import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  agyKeychainTarget,
  agyLoginSlots,
  agyTokenFile,
  slottedCredentials,
  type CredentialSlot
} from './native-credential-slot'
import {
  readAntigravityMacOSCredential,
  writeAntigravityMacOSCredential
} from './native-macos-credentials'
import {
  readAntigravityLinuxCredential,
  writeAntigravityLinuxCredential
} from './native-linux-credentials'
import type { AntigravityCredentialBackend } from './native-account-service'
import {
  createAntigravityWindowsCredentialBackend,
  getAntigravityWindowsHome
} from './native-windows-credentials'
import {
  createAntigravityFileCredentialBackend,
  isAntigravityContainerOrWslHost,
  isAntigravityFileStorageHost
} from './native-file-credentials'
export {
  createAntigravityFileCredentialBackend,
  isAntigravityFileStorageHost
} from './native-file-credentials'

const markerPresent = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false
  )

const CONFLICT =
  'The native Antigravity credential changed during selection; refresh before retrying.'

function hostKeyring(slot: CredentialSlot) {
  if (process.platform === 'darwin') {
    const target = agyKeychainTarget(slot)
    return {
      read: () => readAntigravityMacOSCredential(target),
      write: (contents: string) => writeAntigravityMacOSCredential(contents, target)
    }
  }
  if (process.platform === 'linux') {
    return { read: readAntigravityLinuxCredential, write: writeAntigravityLinuxCredential }
  }
  throw new Error('Native Antigravity account switching is not supported on this host.')
}

/** agy writes this after a keyring timeout and may read its file store for a while after. */
export function antigravityKeyringFallbackMarker(home: string): string {
  return join(home, '.gemini', 'antigravity-cli', 'cache', 'antigravity-keyring-unavailable')
}

const loginFile = (home: string, slot: CredentialSlot) =>
  createAntigravityFileCredentialBackend(
    join(home, '.gemini', 'antigravity-cli', agyTokenFile(slot))
  )

/** agy's login as the files it keeps under `home` where it uses no keyring. */
export function createAntigravityFileLoginBackend(home: string): AntigravityCredentialBackend {
  return slottedCredentials(agyLoginSlots(home, true), {
    legacy: loginFile(home, 'legacy'),
    unified: loginFile(home, 'unified')
  })
}

export function createAntigravityHostCredentialBackend(home: string): AntigravityCredentialBackend {
  if (process.platform === 'win32') {
    return createAntigravityWindowsCredentialBackend(getAntigravityWindowsHome(process.env))
  }
  const fileOnly =
    isAntigravityFileStorageHost(process.env) ||
    (process.platform === 'linux' && isAntigravityContainerOrWslHost())
  if (fileOnly) {
    return createAntigravityFileLoginBackend(home)
  }
  const store = (slot: CredentialSlot) => desktopBackend(home, slot, loginFile(home, slot))
  if (process.platform !== 'darwin') {
    return store('legacy')
  }
  return slottedCredentials(agyLoginSlots(home, false), {
    legacy: store('legacy'),
    unified: store('unified')
  })
}

function desktopBackend(
  home: string,
  slot: CredentialSlot,
  file: AntigravityCredentialBackend
): AntigravityCredentialBackend {
  const keyring = hostKeyring(slot)
  const marker = antigravityKeyringFallbackMarker(home)
  async function read() {
    if (await markerPresent(marker)) {
      throw new Error(
        'Antigravity has a keyring fallback marker; Tavro cannot verify which credential store agy will use.'
      )
    }
    return (await keyring.read()) ?? (await file.read())
  }
  return {
    read,
    async write(contents, expected) {
      if (await markerPresent(marker)) {
        throw new Error(CONFLICT)
      }
      const native = await keyring.read()
      const currentContents = native?.contents ?? (await file.read())?.contents
      if (currentContents !== (expected ?? undefined)) {
        throw new Error(CONFLICT)
      }
      await (native || (process.platform === 'darwin' && !currentContents)
        ? keyring.write(contents)
        : file.write(contents, expected))
      if (await markerPresent(marker)) {
        throw new Error(CONFLICT)
      }
    }
  }
}
