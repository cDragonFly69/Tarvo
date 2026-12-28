import { z } from 'zod'
import { scrubShieldEnvironment } from './shield-environment-scrubber'
import type { ShieldLaunch } from './shield-types'

export function validShieldBinding(value: unknown) {
  return z
    .strictObject({
      proxyNodeId: z
        .string()
        .regex(/^[\w.-]{1,128}$/)
        .optional(),
      lastExit: z
        .strictObject({
          ip: z.union([z.ipv4(), z.ipv6()]),
          country: z.string().regex(/^[A-Z]{2}$/),
          asn: z.string().regex(/^AS\d+$/),
          org: z.string()
        })
        .optional()
    })
    .optional()
    .safeParse(value).success
}

export const PERSONAL_PRIVACY_HOME_PATHS = [
  'Desktop',
  'Documents',
  'Downloads',
  'Library/Containers',
  '.zsh_history',
  '.bash_history',
  '.lesshst'
] as const

export const SENSITIVE_HOME_PATHS = [
  '.netrc',
  '.npmrc',
  '.docker',
  '.pypirc',
  '.git-credentials',
  '.config/gh',
  '.ssh',
  '.aws',
  '.kube',
  '.gnupg',
  '.azure',
  '.config/gcloud',
  'Library/Keychains',
  'Library/Safari',
  'Library/Containers/com.apple.Safari',
  'Library/Cookies',
  ...[
    'Google/Chrome',
    'Arc',
    'BraveSoftware/Brave-Browser',
    'Firefox',
    'Microsoft Edge',
    'Chromium'
  ].map((name) => `Library/Application Support/${name}`)
]

export const SYSTEM_FINGERPRINT_PROBE_BINARIES = [
  '/usr/sbin/system_profiler',
  '/usr/sbin/ioreg',
  '/usr/sbin/scutil',
  '/usr/sbin/networksetup',
  '/sbin/ifconfig',
  '/usr/sbin/arp'
] as const

export const SYSTEM_FINGERPRINT_SYSTEM_PATHS = [
  '/Library/Preferences/.GlobalPreferences.plist',
  '/Library/Preferences/SystemConfiguration/preferences.plist',
  '/Library/Preferences/SystemConfiguration/NetworkInterfaces.plist',
  '/Library/Preferences/SystemConfiguration/com.apple.airport.preferences.plist'
] as const

export const SYSTEM_FINGERPRINT_HOME_PATHS = [
  'Library/Preferences/.GlobalPreferences.plist',
  'Library/Preferences/.GlobalPreferences_m.plist',
  'Library/Preferences/ByHost'
] as const

export function shieldEnvironment(env: NodeJS.ProcessEnv, launch: ShieldLaunch) {
  return scrubShieldEnvironment(env, {
    endpoint: launch.endpoint,
    provider: launch.provider,
    timezone: launch.timezone,
    scrubEnvironment: launch.policy.scrubEnvironment,
    extraAllowedEnvKeys: launch.extraAllowedEnvKeys
  })
}
