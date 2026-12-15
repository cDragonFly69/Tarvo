import { join, resolve as resolvePath } from 'node:path'
import { isCcSwitchEffort } from '../../shared/cc-switch/cc-switch-types'
import {
  getSystemCodexHomePath,
  resolveTavroManagedCodexHomePath
} from '../codex/configuration/homes/codex-home-paths'
import { readPromotedSettingValues } from '../codex/configuration/toml/config-toml-promoted-setting-values'
import {
  parseTomlKeyPath,
  parseTomlTableHeaderPath
} from '../codex/configuration/toml/config-toml-key-path'
import {
  createTomlLineScanState,
  getTomlTableHeader,
  isTomlStructuralLine,
  parseTomlSingleLineStringValue,
  updateTomlLineScanState
} from '../codex/configuration/toml/config-toml-line-scan'

const ROOT_FIELDS = new Set(['model', 'model_provider', 'base_url', 'wire_api'])
const ROUTE_FIELDS = new Set(['base_url', 'wire_api', 'experimental_bearer_token'])

/** CC Switch stores the same root assignments and named provider table as the Codex CLI. */
export function readCcSwitchCodexConfig(source: unknown): {
  model?: string
  provider?: string
  baseURL?: string
  wire?: string
  bearerToken?: string
} {
  const root = new Map<string, string>()
  const providers = new Map<string, Map<string, string>>()
  let table: readonly string[] | null = []
  let state = createTomlLineScanState()
  for (const line of (typeof source === 'string' ? source : '').split('\n')) {
    const structural = isTomlStructuralLine(state)
    state = updateTomlLineScanState(state, line)
    if (!structural) {
      continue
    }
    const header = getTomlTableHeader(line)
    if (header) {
      const next = parseTomlTableHeaderPath(header)
      table = next && !next.isArray ? next.segments : null
      continue
    }
    const key = parseTomlKeyPath(line)
    if (table === null || !key || line[key.end] !== '=') {
      continue
    }
    const path = [...table, ...key.segments]
    const field = path.at(-1)
    if (field === undefined) {
      continue
    }
    const provider =
      path.length === 3 && path[0] === 'model_providers' && ROUTE_FIELDS.has(field)
        ? path[1]
        : undefined
    if (provider === undefined && (path.length !== 1 || !ROOT_FIELDS.has(field))) {
      continue
    }
    const value = parseTomlSingleLineStringValue(line, key.end + 1)
    const tail = value && line.slice(value.end).trim()
    if (!value || (tail && !tail.startsWith('#'))) {
      throw new Error('This provider has an invalid Codex TOML setting.')
    }
    const fields =
      provider === undefined ? root : (providers.get(provider) ?? new Map<string, string>())
    if (fields.has(field)) {
      throw new Error('This provider has duplicate Codex TOML settings.')
    }
    fields.set(field, value.value)
    if (provider !== undefined) {
      providers.set(provider, fields)
    }
  }
  const selected = providers.get(root.get('model_provider') ?? '')
  return {
    model: root.get('model'),
    provider: root.get('model_provider'),
    baseURL: selected?.get('base_url') ?? root.get('base_url'),
    wire: selected?.get('wire_api') ?? root.get('wire_api'),
    bearerToken: selected?.get('experimental_bearer_token')
  }
}

function readEffortFromCodexConfig(home: string): string | undefined {
  try {
    const setting = readPromotedSettingValues(join(home, 'config.toml')).get(
      'model_reasoning_effort'
    )
    if (!setting || setting.multiline) {
      return undefined
    }
    const parsed = parseTomlSingleLineStringValue(setting.raw, 0)
    const value = parsed?.value.trim()
    return value && isCcSwitchEffort(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function readCodexConfiguredEffort(codexHome?: string | null): string | undefined {
  const home = codexHome?.trim() || getSystemCodexHomePath()
  const direct = readEffortFromCodexConfig(home)
  if (direct) {
    return direct
  }
  const systemHome = getSystemCodexHomePath()
  return resolvePath(home) === resolvePath(resolveTavroManagedCodexHomePath()) &&
    resolvePath(home) !== resolvePath(systemHome)
    ? readEffortFromCodexConfig(systemHome)
    : undefined
}
