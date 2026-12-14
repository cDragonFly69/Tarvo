import { RustMultiplexServiceWorker } from '../../rust-runtime/rust-multiplex-client'
import type {
  PluginActivationState,
  PluginConsentLists
} from '../../../shared/plugins/approval/plugin-consent-state'

export type RustArtifactKind = 'file' | 'directory'

export type RustDeclaredArtifactSpec = {
  label: string
  path: string
  kind: RustArtifactKind
  maxBytes?: number
}

export type RustRelayToolPath =
  | { kind: 'tool'; scope: 'bot' | 'host'; credentialId: string }
  | { kind: 'process'; scope: 'host'; process: string }

export type RustNormalizedAgentToolCall = {
  phase: 'before' | 'after'
  payload: {
    agent: string
    workspaceId: string | null
    terminalId?: string
    tool: string
    input: unknown
    callId?: string
    output?: unknown
  }
}

type ToolsPolicyRequest =
  | {
      op: 'resolve_contained_artifact'
      rootDir: string
      rootReal?: string
      relativePath: string
      kind: RustArtifactKind
      maxBytes?: number
    }
  | {
      op: 'validate_declared_artifacts'
      rootDir: string
      artifacts: RustDeclaredArtifactSpec[]
      allowCaseMismatch: boolean
    }
  | {
      op: 'evaluate_plugin_activation'
      systemEnabled: boolean
      killListBlocked: boolean
      hasReleasePolicyError: boolean
      qualifiedKey: string
      currentConsentFingerprint: string
      lists: PluginConsentLists
      isRequiredTeamInstall: boolean
    }
  | {
      op: 'match_relay_tool_path'
      path: string
    }
  | {
      op: 'normalize_agent_tool_call'
      source: string
      hookEventName: string
      hookPayload: unknown
      workspaceId: string | null
      terminalId?: string
    }

type ToolsPolicyResponse = {
  ok?: boolean
  error?: string
  resolvedPath?: string
  validationOk?: boolean
  state?: PluginActivationState
  needsReconsent?: boolean
  matched?: RustRelayToolPath | null
  call?: RustNormalizedAgentToolCall | null
}

let sharedWorker: RustMultiplexServiceWorker<ToolsPolicyRequest, ToolsPolicyResponse> | null = null

function getToolsPolicyWorker(): RustMultiplexServiceWorker<
  ToolsPolicyRequest,
  ToolsPolicyResponse
> {
  if (!sharedWorker) {
    sharedWorker = new RustMultiplexServiceWorker<ToolsPolicyRequest, ToolsPolicyResponse>({
      service: 'tools-policy-ops'
    })
  }
  return sharedWorker
}

export function createRustToolsPolicyClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<ToolsPolicyRequest, ToolsPolicyResponse>({
        service: 'tools-policy-ops',
        executable
      })
    : getToolsPolicyWorker()

  return {
    async resolveContainedArtifact(
      input: {
        rootDir: string
        rootReal?: string
        relativePath: string
        kind: RustArtifactKind
        maxBytes?: number
      },
      signal?: AbortSignal
    ): Promise<string> {
      const response = await worker.request(
        {
          op: 'resolve_contained_artifact',
          rootDir: input.rootDir,
          ...(input.rootReal !== undefined ? { rootReal: input.rootReal } : {}),
          relativePath: input.relativePath,
          kind: input.kind,
          ...(input.maxBytes !== undefined ? { maxBytes: input.maxBytes } : {})
        },
        signal
      )
      if (!response.resolvedPath) {
        throw new Error('tavro-rust tools-policy-ops returned empty resolvedPath')
      }
      return response.resolvedPath
    },

    async validateDeclaredArtifacts(
      rootDir: string,
      artifacts: readonly RustDeclaredArtifactSpec[],
      allowCaseMismatch = false,
      signal?: AbortSignal
    ): Promise<{ ok: true } | { ok: false; error: string }> {
      const response = await worker.request(
        {
          op: 'validate_declared_artifacts',
          rootDir,
          artifacts: [...artifacts],
          allowCaseMismatch
        },
        signal
      )
      if (response.validationOk) {
        return { ok: true }
      }
      return { ok: false, error: response.error ?? 'artifact validation failed' }
    },

    async evaluatePluginActivation(
      input: {
        systemEnabled: boolean
        killListBlocked: boolean
        hasReleasePolicyError: boolean
        qualifiedKey: string
        currentConsentFingerprint: string
        lists: PluginConsentLists
        isRequiredTeamInstall?: boolean
      },
      signal?: AbortSignal
    ): Promise<{ state: PluginActivationState; needsReconsent: boolean }> {
      const response = await worker.request(
        {
          op: 'evaluate_plugin_activation',
          systemEnabled: input.systemEnabled,
          killListBlocked: input.killListBlocked,
          hasReleasePolicyError: input.hasReleasePolicyError,
          qualifiedKey: input.qualifiedKey,
          currentConsentFingerprint: input.currentConsentFingerprint,
          lists: input.lists,
          isRequiredTeamInstall: input.isRequiredTeamInstall ?? false
        },
        signal
      )
      if (!response.state) {
        throw new Error('tavro-rust tools-policy-ops returned empty activation state')
      }
      return {
        state: response.state,
        needsReconsent: Boolean(response.needsReconsent)
      }
    },

    async matchRelayToolPath(
      path: string,
      signal?: AbortSignal
    ): Promise<RustRelayToolPath | null> {
      const response = await worker.request({ op: 'match_relay_tool_path', path }, signal)
      return response.matched ?? null
    },

    async normalizeAgentToolCall(
      input: {
        source: string
        hookEventName: string
        hookPayload: unknown
        workspaceId: string | null
        terminalId?: string
      },
      signal?: AbortSignal
    ): Promise<RustNormalizedAgentToolCall | null> {
      const response = await worker.request(
        {
          op: 'normalize_agent_tool_call',
          source: input.source,
          hookEventName: input.hookEventName,
          hookPayload: input.hookPayload,
          workspaceId: input.workspaceId,
          ...(input.terminalId ? { terminalId: input.terminalId } : {})
        },
        signal
      )
      return response.call ?? null
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export function resolveContainedArtifactViaRust(
  input: {
    rootDir: string
    rootReal?: string
    relativePath: string
    kind: RustArtifactKind
    maxBytes?: number
  },
  signal?: AbortSignal
): Promise<string> {
  return createRustToolsPolicyClient().resolveContainedArtifact(input, signal)
}

export function validateDeclaredArtifactsViaRust(
  rootDir: string,
  artifacts: readonly RustDeclaredArtifactSpec[],
  allowCaseMismatch = false,
  signal?: AbortSignal
): Promise<{ ok: true } | { ok: false; error: string }> {
  return createRustToolsPolicyClient().validateDeclaredArtifacts(
    rootDir,
    artifacts,
    allowCaseMismatch,
    signal
  )
}
