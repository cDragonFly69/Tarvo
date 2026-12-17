import {
  PROTECTED_SECRET_SLOT,
  type ProtectedSecretPlaintext
} from '../../../credentials/protected-secret-persistence'

type ProtectedSettingsSource = {
  opencodeSessionCookie?: string
  httpProxyUrl?: string
  httpProxyConfig?: string
}

export function protectedSettingsPlaintexts(
  settings: ProtectedSettingsSource
): ProtectedSecretPlaintext[] {
  return [
    {
      slot: PROTECTED_SECRET_SLOT.opencodeSessionCookie,
      plaintext: settings.opencodeSessionCookie ?? ''
    },
    {
      slot: PROTECTED_SECRET_SLOT.httpProxyUrl,
      plaintext: settings.httpProxyUrl ?? ''
    },
    {
      slot: PROTECTED_SECRET_SLOT.httpProxyConfig,
      plaintext: settings.httpProxyConfig ?? ''
    }
  ]
}

export function encryptedProtectedSettings(
  settings: ProtectedSettingsSource,
  encrypt: (slot: string, plaintext: string) => string
): Record<'opencodeSessionCookie' | 'httpProxyUrl' | 'httpProxyConfig', string> {
  return {
    opencodeSessionCookie: encrypt(
      PROTECTED_SECRET_SLOT.opencodeSessionCookie,
      settings.opencodeSessionCookie ?? ''
    ),
    httpProxyUrl: encrypt(PROTECTED_SECRET_SLOT.httpProxyUrl, settings.httpProxyUrl ?? ''),
    httpProxyConfig: encrypt(PROTECTED_SECRET_SLOT.httpProxyConfig, settings.httpProxyConfig ?? '')
  }
}
