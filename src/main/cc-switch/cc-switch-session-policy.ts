import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  isCcSwitchApp,
  isCcSwitchEffort,
  isCcSwitchModelId,
  type CcSwitchRoute,
  type CcSwitchRouteBinding,
  type CcSwitchSelection
} from '../../shared/cc-switch/cc-switch-types'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import { sameDshModelId } from '../../shared/agent-session/options/dsh-model-id'

import { AGENT_LAUNCH_CHANGE_BUSY } from '../native-chat/agent-session-wire/options/structured-agent-session-launch-change'

export const CCS_ROUTE_LOCKED = AGENT_LAUNCH_CHANGE_BUSY
export const CCS_OPTIONS_LOCKED = 'Use this chat’s saved CC Switch model and reasoning level.'

export function sameCcSwitchRouteSource(
  current: CcSwitchRouteBinding | undefined,
  next: CcSwitchRouteBinding | null
): boolean {
  return Boolean(
    current &&
    next &&
    current.route.app === next.route.app &&
    current.route.providerId === next.route.providerId &&
    current.endpointIdentity === next.endpointIdentity &&
    current.source === next.source
  )
}

export function sessionCcSwitchSelection(
  record: AgentSessionRecord,
  hasCurrentWork = record.lease.claimStatus !== 'released' || record.lease.ownerProcess !== null
): CcSwitchSelection {
  const current = {
    route: record.ccSwitch?.route ?? null,
    ...(record.modelPicked ? { modelPicked: true as const } : {})
  }
  if (!isCcSwitchApp(record.provider) || !isNativeLocalLocation(record.location)) {
    return {
      ...current,
      canChange: false,
      canChangeOptions: false,
      reason: 'CC Switch is available in local Claude, Codex, and Antigravity chats.'
    }
  }
  if (record.lease.unreconciled) {
    return {
      ...current,
      canChange: false,
      canChangeOptions: false,
      reason: CCS_ROUTE_LOCKED,
      reasonCode: 'busy'
    }
  }
  if (hasCurrentWork) {
    return {
      ...current,
      canChange: false,
      canChangeOptions: record.ccSwitch !== undefined,
      reason: CCS_ROUTE_LOCKED,
      reasonCode: 'busy'
    }
  }
  return { ...current, canChange: true, canChangeOptions: true }
}

export function applySessionCcSwitchRoute(
  record: AgentSessionRecord,
  binding: CcSwitchRouteBinding | null,
  now: number,
  nativeModel?: string,
  modelPicked?: true,
  nativeEffort?: string
): AgentSessionRecord {
  const selection = sessionCcSwitchSelection(record)
  const sameSource = sameCcSwitchRouteSource(record.ccSwitch, binding)
  if (!selection.canChange && !(sameSource && selection.canChangeOptions)) {
    throw new Error(selection.reason)
  }
  if (binding && binding.route.app !== record.provider) {
    throw new Error('The selected CC Switch provider belongs to another CLI.')
  }
  if (nativeModel !== undefined && (binding || !isCcSwitchModelId(nativeModel))) {
    throw new Error('Invalid client model selection.')
  }
  const resetEffort = nativeEffort === 'default' && modelPicked && nativeModel !== undefined
  if (
    nativeEffort !== undefined &&
    (binding || (!resetEffort && !isCcSwitchEffort(nativeEffort)))
  ) {
    throw new Error('Invalid client effort selection.')
  }
  const {
    ccSwitch: previous,
    ccSwitchReset: _reset,
    options: previousOptions,
    modelPicked: previousPick,
    ...rest
  } = record
  const options = { ...previousOptions }
  if (previous) {
    delete options.model
    delete options.effort
  }
  const model = binding?.route.model ?? nativeModel ?? options.model
  if (model !== undefined) {
    options.model = model
  }
  if (binding?.route.effort) {
    options.effort = binding.route.effort
  } else if (binding || resetEffort) {
    delete options.effort
  } else if (nativeEffort !== undefined) {
    options.effort = nativeEffort
  }
  const picked = modelPicked || (previousPick && model && model === previousOptions?.model)
  return {
    ...rest,
    ...(binding ? { ccSwitch: binding } : { ccSwitchReset: true }),
    ...(picked ? { modelPicked: true } : {}),
    options,
    updatedAt: now
  }
}

export function ccSwitchRunOptionsMatch(
  route: CcSwitchRoute,
  options: Readonly<{ model?: string; effort?: string }> | undefined
): boolean {
  const modelMatches =
    options?.model === undefined ||
    (route.app === 'dsh'
      ? sameDshModelId(options.model, route.model)
      : options.model === route.model)
  return modelMatches && (options?.effort === undefined || options.effort === route.effort)
}
