import type { useStructuredAgentSession } from '../use-structured-agent-session'
import type { NativeChatAfterStopSend } from '../../../composer/submit/native-chat-composer-target'

type StopController = Pick<
  ReturnType<typeof useStructuredAgentSession>,
  'canStop' | 'stopPressed' | 'stop' | 'queuedMessages' | 'sendsQueue' | 'queueSendsNext'
>

/** Keep Pause disabled until the host confirms the stop, and queue sends for afterward. */
export function nativeChatStructuredStopControls(
  controller: StopController,
  hostStopping: boolean,
  kickoff?: { live: boolean }
): {
  stopping: boolean
  composer: {
    isWorking: boolean
    isStopping: boolean
    onStop: (() => void) | undefined
    escapeStops: boolean
    steerHead: (() => boolean) | undefined
    afterStop: NativeChatAfterStopSend | undefined
  }
} {
  // A completed turn can arrive before the stop acknowledgement; keep the action in place.
  const stopping = hostStopping || controller.stopPressed
  const stopInFlight = controller.canStop && controller.stopPressed
  return {
    stopping,
    composer: {
      // Stop is offered whenever the chat looks busy, live only once a turn can be stopped.
      isWorking: controller.canStop || controller.queueSendsNext || stopping,
      isStopping: stopping,
      onStop: controller.canStop ? () => void (stopInFlight || controller.stop()) : undefined,
      // A stray Escape (closing the New bot dialog, say) must not stop a new bot's first words.
      escapeStops: !(controller.canStop && kickoff?.live === true),
      steerHead: stopping ? undefined : controller.queuedMessages.steerHead,
      afterStop: stopping ? (controller.sendsQueue ? 'queue' : 'send') : undefined
    }
  }
}

type Session = ReturnType<typeof useStructuredAgentSession>

/** Cancel the shown prompt at its revision; the host routes a card with no running turn. */
export function cancelStructuredPrompt(
  controller: Pick<Session, 'cancel' | 'turnId'>,
  prompt: Session['prompts'][number] | null
): void {
  if (prompt) {
    void controller.cancel(controller.turnId ?? undefined, {
      itemId: prompt.itemId,
      expectedRevision: prompt.revision
    })
  }
}
