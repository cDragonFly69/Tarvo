import { RustMultiplexServiceWorker } from '../../rust-runtime/rust-multiplex-client'
import type { BotToolServer } from '../../../shared/bot-tools'
import type { McpAgentFiles } from '../../../shared/mcp-servers/mcp-servers'
import type { PluginSurface } from '../../../shared/plugins/frames/plugin-protocol'

export type RustHostCallScanEntry = {
  file: string
  surface: PluginSurface
}

export type RustHostApiMethodSpec = {
  proposed: boolean
  deprecatedSince?: number
  surfaces: PluginSurface[]
  releaseBySurface: Record<string, string | null>
}

export type RustHostApiCatalog = {
  major: number
  minor: number
  hasSince: string
  namespaces: string[]
  methods: Record<string, RustHostApiMethodSpec>
}

export type RustHostCallFindings = {
  errors: string[]
  warnings: string[]
}

export type RustRawBotToolEntry = {
  server: BotToolServer
  extras: Record<string, unknown>
}

export type RustMcpHostEntry = RustRawBotToolEntry & { id: string }

export type RustPluginMcpServer = {
  pluginKey: string
  pluginName: string
  server: BotToolServer
}

export type RustSortedPluginServer = {
  server: BotToolServer
  unsorted: boolean
  signInCredentialIds: string[]
}

export type RustSelectedCredentialRef = {
  itemKey: string
  credentialId: string
}

export type RustPluginMcpSyncPlan = {
  nextEntries: RustMcpHostEntry[]
  changed: boolean
  settled: boolean
  selectedCredentials: RustSelectedCredentialRef[]
}

type ManifestMcpRequest =
  | { op: 'read_plugin_manifest_bytes'; rootDir: string; name: string }
  | { op: 'read_plugin_manifest_text'; rootDir: string }
  | { op: 'validate_manifest_json_boundaries'; rawJson: string }
  | {
      op: 'validate_plugin_host_calls'
      rootDir: string
      entries: RustHostCallScanEntry[]
      declaredEngine: string
      hostApi: RustHostApiCatalog
    }
  | {
      op: 'normalize_mcp_host_list'
      entries: RustRawBotToolEntry[]
      file: Readonly<Record<string, unknown>>
    }
  | {
      op: 'find_plugin_mcp_servers_needing_sort'
      currentEntries: RustMcpHostEntry[]
      declared: RustPluginMcpServer[]
    }
  | {
      op: 'plan_plugin_mcp_sync'
      currentEntries: RustMcpHostEntry[]
      declared: RustPluginMcpServer[]
      held: string[]
      sorted: Record<string, RustSortedPluginServer>
    }

type ManifestMcpResponse = {
  ok?: boolean
  error?: string
  base64?: string
  filename?: string
  text?: string
  valid?: boolean
  errors?: string[]
  warnings?: string[]
  entries?: RustMcpHostEntry[]
  assigned?: boolean
  agentFiles?: McpAgentFiles
  keys?: string[]
  nextEntries?: RustMcpHostEntry[]
  changed?: boolean
  settled?: boolean
  selectedCredentials?: RustSelectedCredentialRef[]
}

let sharedWorker: RustMultiplexServiceWorker<ManifestMcpRequest, ManifestMcpResponse> | null = null

function getManifestMcpWorker(): RustMultiplexServiceWorker<
  ManifestMcpRequest,
  ManifestMcpResponse
> {
  if (!sharedWorker) {
    sharedWorker = new RustMultiplexServiceWorker<ManifestMcpRequest, ManifestMcpResponse>({
      service: 'tools-policy-ops'
    })
  }
  return sharedWorker
}

export function createRustManifestMcpClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<ManifestMcpRequest, ManifestMcpResponse>({
        service: 'tools-policy-ops',
        executable
      })
    : getManifestMcpWorker()

  return {
    async readPluginManifestBytes(
      rootDir: string,
      name: string,
      signal?: AbortSignal
    ): Promise<Buffer> {
      const res = await worker.request({ op: 'read_plugin_manifest_bytes', rootDir, name }, signal)
      if (typeof res.base64 !== 'string') {
        throw new Error('tavro-rust tools-policy-ops returned empty manifest bytes')
      }
      return Buffer.from(res.base64, 'base64')
    },

    async readPluginManifestText(
      rootDir: string,
      signal?: AbortSignal
    ): Promise<{ filename: string; text: string }> {
      const res = await worker.request({ op: 'read_plugin_manifest_text', rootDir }, signal)
      if (typeof res.text !== 'string' || typeof res.filename !== 'string') {
        throw new Error('tavro-rust tools-policy-ops returned empty manifest text')
      }
      return { filename: res.filename, text: res.text }
    },

    async validateManifestJsonBoundaries(rawJson: string, signal?: AbortSignal): Promise<boolean> {
      const res = await worker.request({ op: 'validate_manifest_json_boundaries', rawJson }, signal)
      return Boolean(res.valid)
    },

    async validatePluginHostCalls(
      input: {
        rootDir: string
        entries: RustHostCallScanEntry[]
        declaredEngine: string
        hostApi: RustHostApiCatalog
      },
      signal?: AbortSignal
    ): Promise<RustHostCallFindings> {
      const res = await worker.request({ op: 'validate_plugin_host_calls', ...input }, signal)
      return { errors: res.errors ?? [], warnings: res.warnings ?? [] }
    },

    async normalizeMcpHostList(
      entries: readonly RustRawBotToolEntry[],
      file: Readonly<Record<string, unknown>>,
      signal?: AbortSignal
    ): Promise<{ entries: RustMcpHostEntry[]; assigned: boolean; agentFiles: McpAgentFiles }> {
      const res = await worker.request(
        { op: 'normalize_mcp_host_list', entries: [...entries], file },
        signal
      )
      if (!res.entries || !res.agentFiles) {
        throw new Error('tavro-rust tools-policy-ops returned empty normalized MCP host list')
      }
      return { entries: res.entries, assigned: Boolean(res.assigned), agentFiles: res.agentFiles }
    },

    async findPluginMcpServersNeedingSort(
      currentEntries: readonly RustMcpHostEntry[],
      declared: readonly RustPluginMcpServer[],
      signal?: AbortSignal
    ): Promise<string[]> {
      const res = await worker.request(
        {
          op: 'find_plugin_mcp_servers_needing_sort',
          currentEntries: [...currentEntries],
          declared: [...declared]
        },
        signal
      )
      return res.keys ?? []
    },

    async planPluginMcpSync(
      input: {
        currentEntries: readonly RustMcpHostEntry[]
        declared: readonly RustPluginMcpServer[]
        held: readonly string[]
        sorted: Record<string, RustSortedPluginServer>
      },
      signal?: AbortSignal
    ): Promise<RustPluginMcpSyncPlan> {
      const res = await worker.request(
        {
          op: 'plan_plugin_mcp_sync',
          currentEntries: [...input.currentEntries],
          declared: [...input.declared],
          held: [...input.held],
          sorted: input.sorted
        },
        signal
      )
      if (!res.nextEntries) {
        throw new Error('tavro-rust tools-policy-ops returned empty plugin MCP sync plan')
      }
      return {
        nextEntries: res.nextEntries,
        changed: Boolean(res.changed),
        settled: Boolean(res.settled),
        selectedCredentials: res.selectedCredentials ?? []
      }
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export const readPluginManifestBytesViaRust = (
  rootDir: string,
  name: string,
  signal?: AbortSignal
): Promise<Buffer> => createRustManifestMcpClient().readPluginManifestBytes(rootDir, name, signal)

export const readPluginManifestTextViaRust = (
  rootDir: string,
  signal?: AbortSignal
): Promise<{ filename: string; text: string }> =>
  createRustManifestMcpClient().readPluginManifestText(rootDir, signal)

export const validatePluginHostCallsViaRust = (
  input: {
    rootDir: string
    entries: RustHostCallScanEntry[]
    declaredEngine: string
    hostApi: RustHostApiCatalog
  },
  signal?: AbortSignal
): Promise<RustHostCallFindings> =>
  createRustManifestMcpClient().validatePluginHostCalls(input, signal)

export const normalizeMcpHostListViaRust = (
  entries: readonly RustRawBotToolEntry[],
  file: Readonly<Record<string, unknown>>,
  signal?: AbortSignal
): Promise<{ entries: RustMcpHostEntry[]; assigned: boolean; agentFiles: McpAgentFiles }> =>
  createRustManifestMcpClient().normalizeMcpHostList(entries, file, signal)

export const findPluginMcpServersNeedingSortViaRust = (
  currentEntries: readonly RustMcpHostEntry[],
  declared: readonly RustPluginMcpServer[],
  signal?: AbortSignal
): Promise<string[]> =>
  createRustManifestMcpClient().findPluginMcpServersNeedingSort(currentEntries, declared, signal)

export const planPluginMcpSyncViaRust = (
  input: {
    currentEntries: readonly RustMcpHostEntry[]
    declared: readonly RustPluginMcpServer[]
    held: readonly string[]
    sorted: Record<string, RustSortedPluginServer>
  },
  signal?: AbortSignal
): Promise<RustPluginMcpSyncPlan> => createRustManifestMcpClient().planPluginMcpSync(input, signal)
