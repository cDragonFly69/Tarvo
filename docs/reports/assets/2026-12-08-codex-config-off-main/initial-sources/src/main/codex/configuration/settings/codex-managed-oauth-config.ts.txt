import { parse, stringify, type TomlTable } from 'smol-toml'
import {
  createTomlLineScanState,
  getTomlTableHeader,
  isTomlStructuralLine,
  updateTomlLineScanState
} from '../toml/config-toml-line-scan'
import { parseTomlKeyPath, parseTomlTableHeaderPath } from '../toml/config-toml-key-path'

const OAUTH_SETTINGS = {
  model_provider: 'openai',
  cli_auth_credentials_store: 'file'
} as const
const AUTH_ROUTE_KEYS = new Set([
  ...Object.keys(OAUTH_SETTINGS),
  'forced_login_method',
  'openai_base_url'
])

function readConfig(config: string): TomlTable {
  try {
    return parse(config)
  } catch {
    // TOML parser errors can include API credentials from the offending line.
    throw new Error('Managed Codex account config is not valid TOML.')
  }
}

function isTable(value: unknown): value is TomlTable {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Preserve ordinary settings byte-for-byte so their promotion baselines remain comparable. */
function withoutAuthAndProfiles(config: string): string {
  let state = createTomlLineScanState()
  let table: string[] = []
  let skipAssignment = false
  const kept: string[] = []
  for (const line of config.split('\n')) {
    if (isTomlStructuralLine(state)) {
      const header = getTomlTableHeader(line)
      if (header) {
        table = parseTomlTableHeaderPath(header)?.segments ?? []
        skipAssignment = false
      } else {
        const key = parseTomlKeyPath(line)
        const path = key && line[key.end] === '=' ? [...table, ...key.segments] : []
        skipAssignment =
          path[0] === 'profiles' || (path.length === 1 && AUTH_ROUTE_KEYS.has(path[0]!))
      }
    }
    if (table[0] !== 'profiles' && !skipAssignment) {
      kept.push(line)
    }
    state = updateTomlLineScanState(state, line)
  }
  return kept.join('\n').trimEnd()
}

function accountAuthConfig(config: string, oauth: boolean): string {
  const parsed = readConfig(config)
  const newline = config.includes('\r\n') ? '\r\n' : '\n'
  const profiles = parsed.profiles
  if (profiles !== undefined && !isTable(profiles)) {
    throw new Error('Managed Codex account profiles must be TOML tables.')
  }
  const blocks = [withoutAuthAndProfiles(config)]
  if (isTable(profiles)) {
    const adjusted = Object.fromEntries(
      Object.entries(profiles).map(([name, profile]) => {
        if (!isTable(profile)) {
          throw new Error('Managed Codex account profile must be a TOML table.')
        }
        const ordinary = Object.fromEntries(
          Object.entries(profile).filter(([key]) => !AUTH_ROUTE_KEYS.has(key))
        )
        return [name, oauth ? { ...ordinary, model_provider: 'openai' } : ordinary]
      })
    )
    blocks.push(stringify({ profiles: adjusted }).trimEnd().replaceAll('\n', newline))
  }
  if (oauth) {
    blocks.unshift(
      Object.entries(OAUTH_SETTINGS)
        .map(([key, value]) => `${key} = ${JSON.stringify(value)}`)
        .join(newline)
    )
  }
  return blocks.filter(Boolean).join(newline) + newline
}

/** An account's default route stays OAuth; explicit CLI/API route overrides still take precedence. */
export function applyManagedCodexOAuthConfig(config: string): string {
  return accountAuthConfig(config, true)
}

/** Account defaults must never seed the system provider when its source config is missing. */
export function stripManagedCodexOAuthConfig(config: string): string {
  return accountAuthConfig(config, false)
}
