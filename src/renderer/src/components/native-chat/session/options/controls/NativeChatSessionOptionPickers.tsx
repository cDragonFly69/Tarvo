import { memo, useEffect, useState } from 'react'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { sortNativeChatSessionOptions } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-snapshot'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatOptionPickerRequest } from './native-chat-option-picker-request'
import { runSessionOptionSurfaceCall } from './native-chat-session-option-surface-call'
import { awaitPendingAntigravityAccountSwitch } from './antigravity-account-switch-gate'
import { useNativeChatCcSwitch } from './use-native-chat-cc-switch'
import {
  isNativeChatEffortDescriptor,
  syncNativeChatBotLaunch
} from './native-chat-option-bot-launch-sync'
import { NativeChatSessionOptionPopover } from './NativeChatSessionOptionPopover'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'

export type NativeChatSessionOptionPickersProps = {
  surface: SessionOptionsSurface | null
  snapshot: SessionOptionDescriptor[]
  isWorking: boolean
  localSessionId?: string
  isBlankDraft?: boolean
  agent?: string
  hideWhenEmpty?: boolean
  pickerRequest?: NativeChatOptionPickerRequest | null
  /** Where focus lands after a visit that changed something; see `useNativeChatPickerFocusReturn`. */
  focusComposer?: () => void
}

function fallbackAgentModelDescriptor(
  agent: string,
  t: Translate = translate
): SessionOptionDescriptor {
  return {
    id: 'model',
    label: t(
      'auto.components.native.chat.session.options.controls.NativeChatSessionOptionPickers.6d8f2314d7',
      'Model'
    ),
    category: 'model',
    transport: 'agent-session',
    valueSource: 'unknown',
    settable: false,
    kind: {
      type: 'select',
      choices: [],
      placeholder: structuredAgentLabel(agent)
    }
  }
}

/** A descriptor write in flight; its value shows until it settles. */
type PendingPick = { id: string; value?: SessionOptionValue }

// Show pending picks in place while open; refusal restores the host snapshot.
function withPendingValue(
  descriptor: SessionOptionDescriptor,
  pending: PendingPick | null
): SessionOptionDescriptor {
  if (pending?.id !== descriptor.id) {
    return descriptor
  }
  const { kind } = descriptor
  if (kind.type === 'select' && typeof pending.value === 'string') {
    return {
      ...descriptor,
      valueSource: 'dispatched',
      kind: { ...kind, currentValue: pending.value }
    }
  }
  if (kind.type === 'boolean' && typeof pending.value === 'boolean') {
    return {
      ...descriptor,
      valueSource: 'dispatched',
      kind: { ...kind, currentValue: pending.value }
    }
  }
  return descriptor
}

function NativeChatSessionOptionPickersInner({
  surface,
  snapshot,
  isWorking,
  localSessionId,
  isBlankDraft,
  agent,
  hideWhenEmpty,
  pickerRequest,
  focusComposer
}: NativeChatSessionOptionPickersProps): React.JSX.Element | null {
  const t = useTranslate()
  useUiLanguageRevision()
  const ccSwitch = useNativeChatCcSwitch(localSessionId, agent, isBlankDraft)
  const [pending, setPending] = useState<ReadonlyMap<string, PendingPick>>(() => new Map())
  // Consume requests even without a usable picker so composer remounts cannot reopen them.
  useEffect(() => pickerRequest?.consume(), [pickerRequest])
  const reportedModel =
    snapshot.find((descriptor) => descriptor.category === 'model') ??
    (!hideWhenEmpty && agent ? fallbackAgentModelDescriptor(agent, t) : undefined)
  if (!surface || !reportedModel) {
    return null
  }
  const model = withPendingValue(reportedModel, pending.get(reportedModel.id) ?? null)
  const options = sortNativeChatSessionOptions(snapshot)
    .filter((descriptor) => descriptor.id !== 'interactionMode')
    .map((descriptor) => withPendingValue(descriptor, pending.get(descriptor.id) ?? null))

  const markPending = (id: string) => (pick: PendingPick | null) => {
    setPending((current) => {
      const next = new Map(current)
      if (pick === null) {
        next.delete(id)
      } else {
        next.set(id, pick)
      }
      return next
    })
  }

  return (
    <div className="flex min-w-0 items-center gap-1 text-chat-foreground-faint">
      <NativeChatSessionOptionPopover
        agent={agent}
        ccSwitch={ccSwitch}
        onDemandModels={(relist) => surface.demandModelCatalog?.({ relist })}
        onPickModel={async (value) => {
          markPending(model.id)({ id: model.id, value })
          try {
            if (agent === 'antigravity') {
              await awaitPendingAntigravityAccountSwitch()
            }
            const result = await surface.setOption(model.id, value)
            await syncNativeChatBotLaunch({
              sessionId: localSessionId,
              executionHostId: surface.executionHostId,
              agent,
              route: ccSwitch.selection?.route,
              model,
              options,
              change: { kind: 'model', value }
            })
            return result
          } finally {
            markPending(model.id)(null)
          }
        }}
        cliUpdate={surface.cliUpdate}
        model={model}
        options={options}
        isWorking={isWorking}
        pendingIds={new Set(pending.keys())}
        request={pickerRequest ?? null}
        onSet={(descriptor, value) =>
          runSessionOptionSurfaceCall(
            { id: descriptor.id, value },
            markPending(descriptor.id),
            async () => {
              if (agent === 'antigravity') {
                await awaitPendingAntigravityAccountSwitch()
              }
              const result = await surface.setOption(descriptor.id, value)
              if (isNativeChatEffortDescriptor(descriptor)) {
                await syncNativeChatBotLaunch({
                  sessionId: localSessionId,
                  executionHostId: surface.executionHostId,
                  agent,
                  route: ccSwitch.selection?.route,
                  model,
                  options,
                  change: { kind: 'effort', value }
                })
              }
              return result
            }
          )
        }
        onAction={(descriptor) =>
          runSessionOptionSurfaceCall({ id: descriptor.id }, markPending(descriptor.id), () =>
            surface.invokeAction(descriptor.id)
          )
        }
        focusComposer={focusComposer}
      />
    </div>
  )
}

export const NativeChatSessionOptionPickers = memo(NativeChatSessionOptionPickersInner)
