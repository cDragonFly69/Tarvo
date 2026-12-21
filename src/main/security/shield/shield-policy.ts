import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { ShieldPolicy, ShieldLaunch } from './shield-types'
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

export async function prepareShieldPolicy(input: ShieldPolicy): Promise<ShieldPolicy> {
  const policy = { ...input }
  if (policy.tier !== 'privacy-shield') {
    return policy
  }
  const paths = [...policy.allowedWorkspacePaths, tmpdir()]
  if (!paths.every((path) => isAbsolute(path))) {
    throw new Error('Expected absolute Shield workspace paths')
  }
  return {
    ...policy,
    allowedWorkspacePaths: await Promise.all(paths.map((path) => realpath(path)))
  }
}
export const SENSITIVE_HOME_PATHS = [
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
const safeKeys = new Set(
  'HOME USER LOGNAME SHELL PATH LANG LC_ALL LC_CTYPE TERM COLORTERM TMPDIR TMP TEMP PWD ZDOTDIR XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME'.split(
    ' '
  )
)
const providerKeys = {
  claude: ['CLAUDE_CONFIG_DIR', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL'],
  codex: ['CODEX_HOME', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'],
  antigravity: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTIGRAVITY_HOME'],
  acp: []
}
export function shieldEnvironment(env: NodeJS.ProcessEnv, { endpoint, provider }: ShieldLaunch) {
  const allowed = new Set([...safeKeys, ...(provider ? providerKeys[provider] : [])])
  const clean: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && allowed.has(key)) {
      clean[key] = value
    }
  }
  if (endpoint) {
    Object.assign(clean, {
      HTTP_PROXY: endpoint,
      HTTPS_PROXY: endpoint,
      ALL_PROXY: endpoint,
      http_proxy: endpoint,
      https_proxy: endpoint,
      all_proxy: endpoint
    })
  }
  clean.NO_PROXY = clean.no_proxy = '127.0.0.1,localhost,::1'
  return clean
}
