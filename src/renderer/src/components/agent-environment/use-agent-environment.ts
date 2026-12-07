import { useEffect, useRef, useState } from 'react'
import type { Translate } from '@/i18n/use-translate'
import { translate as t } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ensureLocalRuntimeCapabilities } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import {
  AGENT_ENVIRONMENT_CAPABILITY,
  AGENT_ENVIRONMENT_SETTINGS_CAPABILITY,
  type AgentEnvironmentAgent,
  type AgentEnvironmentSettingsSection,
  type AgentEnvironmentStatus
} from '../../../../shared/agent-environment/agent-environment-types'
import { errorMessage } from '../../../../shared/errors/error-message'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const READ_TIMEOUT_MS = 30_000
const CHECK_TIMEOUT_MS = 60_000
const SYSTEM_AUTHORIZATION_TIMEOUT_MS = 180_000

export type EnvironmentOperation = 'loading' | 'checking' | 'applying' | 'restoring'
type EnvironmentState = {
  status: AgentEnvironmentStatus
  pending: EnvironmentOperation | null
  error: string | null
}
type EnvironmentAction =
  | { type: 'loading'; initial?: boolean; fresh?: boolean }
  | { type: 'checking' }
  | { type: 'applying'; reportId: string }
  | { type: 'restoring'; id: string }
type ActionResult = { status?: AgentEnvironmentStatus; error: string | null }

async function environmentCall<TResult = AgentEnvironmentStatus>(
  target: RuntimeClientTarget,
  method: string,
  params: unknown,
  timeoutMs: number,
  t: Translate,
  signal?: AbortSignal,
  options: { capability?: string; onCapabilities?: (capabilities: readonly string[]) => void } = {}
): Promise<TResult> {
  const capability = options.capability ?? AGENT_ENVIRONMENT_CAPABILITY
  const unsupported = (): Error =>
    new Error(
      t('agentEnvironment.unsupported', 'Update Tavro on this host to use environment checks.')
    )
  if (target.kind === 'local') {
    const capabilities = await ensureLocalRuntimeCapabilities()
    if (capabilities === null) {
      throw new Error(
        t('agentEnvironment.hostUnavailable', 'Could not read this host’s capabilities. Try again.')
      )
    }
    if (!capabilities.includes(capability)) {
      throw unsupported()
    }
    options.onCapabilities?.(capabilities)
  }
  const status = await callRuntimeRpc<TResult>(target, method, params, {
    timeoutMs,
    signal,
    wake: true,
    paramsForStatus: (hostStatus) => {
      if (target.kind === 'environment' && !hostStatus?.capabilities?.includes(capability)) {
        throw unsupported()
      }
      if (target.kind === 'environment') {
        options.onCapabilities?.(hostStatus?.capabilities ?? [])
      }
      return params
    }
  })
  signal?.throwIfAborted()
  return status
}

async function performEnvironmentAction({
  target,
  agent,
  action,
  t,
  signal,
  onStatus,
  onFailure,
  onChecking,
  onCapabilities
}: {
  target: RuntimeClientTarget
  agent: AgentEnvironmentAgent
  action: EnvironmentAction
  t: Translate
  signal?: AbortSignal
  onStatus?: (status: AgentEnvironmentStatus) => void
  onFailure?: (error: string) => void
  onChecking?: () => void
  onCapabilities?: (capabilities: readonly string[]) => void
}): Promise<ActionResult> {
  const readStatus = (): Promise<AgentEnvironmentStatus> =>
    environmentCall(target, 'agentEnvironment.status', { agent }, READ_TIMEOUT_MS, t, signal, {
      onCapabilities
    })
  try {
    if (action.type === 'loading') {
      const cached = await readStatus()
      onStatus?.(cached)
      if (!action.initial || (!action.fresh && (cached.report || cached.reportError))) {
        return { status: cached, error: null }
      }
      onChecking?.()
      const status = await environmentCall(
        target,
        'agentEnvironment.check',
        { agent },
        CHECK_TIMEOUT_MS,
        t,
        signal
      )
      return { status, error: null }
    }
    const method = {
      checking: 'agentEnvironment.check',
      applying: 'agentEnvironment.apply',
      restoring: 'agentEnvironment.restore'
    }[action.type]
    const params =
      action.type === 'applying'
        ? { agent, reportId: action.reportId }
        : action.type === 'restoring'
          ? { agent, id: action.id }
          : { agent }
    return {
      status: await environmentCall(
        target,
        method,
        params,
        action.type === 'checking' ? CHECK_TIMEOUT_MS : SYSTEM_AUTHORIZATION_TIMEOUT_MS,
        t,
        signal
      ),
      error: null
    }
  } catch (error) {
    if (action.type !== 'applying' && action.type !== 'restoring') {
      return { error: errorMessage(error) }
    }
    onFailure?.(errorMessage(error))
    try {
      return { status: await readStatus(), error: errorMessage(error) }
    } catch (readError) {
      return {
        error: `${errorMessage(error)} ${t('agentEnvironment.statusRefreshFailed', 'Could not reload the saved recovery state: {{error}}', { error: errorMessage(readError) })}`
      }
    }
  }
}

export function useAgentEnvironment(
  target: RuntimeClientTarget,
  agent: AgentEnvironmentAgent,
  freshOnOpen = false
) {
  const mounted = useRef(false)
  const generation = useRef(0)
  const busy = useRef(true)
  const [settingsAvailable, setSettingsAvailable] = useState(false)
  const [state, setState] = useState<EnvironmentState>({
    status: { report: null, restore: null },
    pending: 'loading',
    error: null
  })

  useEffect(() => {
    const controller = new AbortController()
    mounted.current = true
    generation.current += 1
    busy.current = true
    setSettingsAvailable(false)
    void performEnvironmentAction({
      target,
      agent,
      action: { type: 'loading', initial: true, fresh: freshOnOpen },
      t,
      signal: controller.signal,
      onCapabilities: (capabilities) => {
        if (!controller.signal.aborted) {
          setSettingsAvailable(capabilities.includes(AGENT_ENVIRONMENT_SETTINGS_CAPABILITY))
        }
      },
      onStatus: (status) => setState((previous) => ({ ...previous, status })),
      onChecking: () => setState((previous) => ({ ...previous, pending: 'checking' }))
    }).then((result) => {
      if (controller.signal.aborted) {
        return
      }
      busy.current = false
      setState((previous) => ({
        status: result.status ?? previous.status,
        pending: null,
        error: result.error
      }))
    })
    return () => {
      mounted.current = false
      generation.current += 1
      controller.abort()
    }
  }, [agent, target, freshOnOpen])

  const run = (action: EnvironmentAction): void => {
    if (busy.current) {
      return
    }
    busy.current = true
    const owner = generation.current
    const isCurrent = () => mounted.current && generation.current === owner
    setState((previous) => ({ ...previous, pending: action.type, error: null }))
    void performEnvironmentAction({
      target,
      agent,
      action,
      t,
      onFailure: (error) => {
        if (isCurrent()) {
          setState((previous) => ({ ...previous, error }))
        }
      }
    }).then((result) => {
      if (isCurrent()) {
        busy.current = false
        setState((previous) => ({
          status: result.status ?? previous.status,
          pending: null,
          error: result.error
        }))
      }
    })
  }

  return {
    ...state,
    settingsAvailable,
    openSettings: (section: AgentEnvironmentSettingsSection): void => {
      if (busy.current || !settingsAvailable || state.status.report?.platform !== 'darwin') {
        return
      }
      busy.current = true
      const owner = generation.current
      const isCurrent = () => mounted.current && generation.current === owner
      setState((previous) => ({ ...previous, pending: 'loading', error: null }))
      void environmentCall<void>(
        target,
        'agentEnvironment.openSettings',
        { section },
        READ_TIMEOUT_MS,
        t,
        undefined,
        {
          capability: AGENT_ENVIRONMENT_SETTINGS_CAPABILITY
        }
      )
        .then(() => {
          if (isCurrent()) {
            setState((previous) => ({ ...previous, pending: null }))
          }
        })
        .catch((error: unknown) => {
          if (isCurrent()) {
            setState((previous) => ({ ...previous, pending: null, error: errorMessage(error) }))
          }
        })
        .finally(() => {
          if (isCurrent()) {
            busy.current = false
          }
        })
    },
    reload: () => run({ type: 'loading' }),
    check: () => run({ type: 'checking' }),
    apply: () => {
      if (
        state.status.report?.configurable &&
        state.status.report.changes.length > 0 &&
        !state.status.restore
      ) {
        run({ type: 'applying', reportId: state.status.report.id })
      }
    },
    restore: () => {
      if (state.status.restore) {
        run({ type: 'restoring', id: state.status.restore.id })
      }
    }
  }
}
