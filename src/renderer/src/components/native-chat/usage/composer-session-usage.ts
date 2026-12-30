import type { useStructuredAgentSession } from '../session/structured/use-structured-agent-session'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'

type UsageController = Pick<
  ReturnType<typeof useStructuredAgentSession>,
  'contextUsage' | 'journalItems' | 'providerSession' | 'optionSnapshot'
>

export function composerSessionUsage(
  controller: UsageController,
  agent: string,
  sessionId: string,
  memberName?: string
): Pick<NativeChatStructuredComposerTransport, 'usageSession' | 'contextUsage' | 'journalItems'> {
  const modelOption = controller.optionSnapshot.find(
    (option) =>
      (option.category === 'model' || option.id === 'model') && option.kind.type === 'select'
  )
  let modelLabel: string | undefined
  if (modelOption && modelOption.kind.type === 'select') {
    const value =
      modelOption.activeValue ?? modelOption.kind.currentValue ?? modelOption.kind.reportedValue
    if (value) {
      const matched = modelOption.kind.choices.find((choice) => choice.value === value)
      modelLabel = matched?.label ?? value
    }
  }
  return {
    contextUsage: controller.contextUsage,
    journalItems: controller.journalItems,
    usageSession: {
      agent,
      sessionId,
      memberName,
      modelLabel,
      providerSessionId: controller.providerSession?.id,
      transcriptPath: controller.providerSession?.transcriptPath
    }
  }
}
