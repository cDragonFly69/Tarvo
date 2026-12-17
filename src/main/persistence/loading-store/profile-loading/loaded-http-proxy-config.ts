import {
  parseStructuredProxyConfig,
  serializeStructuredProxyConfig
} from '../../../../shared/network/network-proxy'
import {
  PROTECTED_SECRET_SLOT,
  type ProtectedSecretPersistence
} from '../../../credentials/protected-secret-persistence'

type ProtectedSecrets = Pick<ProtectedSecretPersistence, 'decryptWithStatus' | 'removeRetainedBlob'>
type LoadedProxySettings = { httpProxyConfig?: string }

/** Decrypts and validates a saved structured proxy profile; returns true when a resave is needed. */
export function decryptLoadedHttpProxyConfig(
  settings: LoadedProxySettings,
  protectedSecrets: ProtectedSecrets
): boolean {
  if (typeof settings.httpProxyConfig !== 'string' || !settings.httpProxyConfig) {
    return false
  }
  const decryptedConfig = protectedSecrets.decryptWithStatus(
    PROTECTED_SECRET_SLOT.httpProxyConfig,
    settings.httpProxyConfig,
    (value) => parseStructuredProxyConfig(value) !== null
  )
  if (
    decryptedConfig.status === 'unavailable' ||
    (decryptedConfig.status === 'failed' && !decryptedConfig.plaintext)
  ) {
    settings.httpProxyConfig = ''
    return false
  }
  const structured = parseStructuredProxyConfig(decryptedConfig.plaintext)
  if (structured) {
    settings.httpProxyConfig = serializeStructuredProxyConfig(structured)
    return false
  }
  console.warn(
    '[persistence] httpProxyConfig could not be decrypted — clearing the stored structured proxy profile.'
  )
  settings.httpProxyConfig = ''
  protectedSecrets.removeRetainedBlob(PROTECTED_SECRET_SLOT.httpProxyConfig)
  return true
}
