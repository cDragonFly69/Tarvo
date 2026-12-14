import type { Automation } from '../../shared/automations/automation-definition'
import type { AutomationRun } from '../../shared/automations/history/automation-run'
import type {
  AutomationEventTrigger,
  AutomationRunEvent
} from '../../shared/automation-event-triggers'
import type { BotWorkHours } from '../../shared/bots/bot-work-hours'

export type RustAutomationRunSummary = {
  id: string
  status: string
  trigger: string
  errorCode?: string | null
  eventKey?: string | null
  eventOccurredAt?: number | null
  eventKeys?: string[]
}

export type RustDueRunWindowInput = {
  enabled: boolean
  createdAt: number
  nextRunAt: number
  dtstart: number
  rrule: string
  timezone?: string | null
  missedRunGraceMinutes: number
  once?: { by?: number } | null
  runs: readonly RustAutomationRunSummary[]
  now: number
  wakeGateDelayMs?: number
}

export type RustDueRunAction =
  | 'skip_disabled'
  | 'remove_finished_wait'
  | 'not_due'
  | 'once_already_claimed'
  | 'once_expire'
  | 'once_run_deadline'
  | 'scheduled_advance_only'
  | 'scheduled_missed'
  | 'scheduled_run'

export type RustDueRunWindowDecision = {
  removeFinishedWait: boolean
  due: boolean
  action: RustDueRunAction
  dueAt?: number
  scheduledFor?: number
  nextRunAt?: number
  missedBeyondGrace: boolean
  deferredRunIds: string[]
}

export type RustBotWorkHoursInput = {
  workHours?: BotWorkHours | null
  trigger: string
  now: number
}

export type RustBotWorkHoursEvaluation = {
  workingNow: boolean
  allowed: boolean
  holdErrorCode?: 'botOutsideWorkHours'
  nextAvailableAt?: number
}

export type RustAutomationTriggerRule = {
  id: string
  source?: string
  event?: string
  in?: string[]
  textContains?: string
  label?: string
  run?: string
  subject?: string
  from?: string[]
  onOwnerMessage?: boolean
  fromOwner?: boolean
}

export type RustAutomationEventCandidate = {
  triggerId: string
  source?: string
  event?: string
  key: string
  subject?: string
  occurredAt: number
  actorId?: string
  fromOwner?: boolean
  place?: string
  text?: string
  label?: string
  run?: string
  onOwnerMessage?: boolean
}

export type RustEventTriggerEvalInput = {
  enabled: boolean
  createdAt: number
  missedRunGraceMinutes: number
  hasOnce?: boolean
  triggers: readonly RustAutomationTriggerRule[]
  event: RustAutomationEventCandidate
  runs: readonly RustAutomationRunSummary[]
  now: number
  matchFilters?: boolean
}

export type RustEventTriggerDecision =
  | 'ignore_not_taking'
  | 'ignore_filter_mismatch'
  | 'ignore_once_claimed'
  | 'deduped_existing_run'
  | 'missed_beyond_grace'
  | 'admit'

export type RustEventTriggerEvaluation = {
  takesAutomation: boolean
  filterMatched: boolean
  onceClaimed: boolean
  duplicateRunId?: string
  missedBeyondGrace: boolean
  decision: RustEventTriggerDecision
  latestEventRunId?: string
}

export type RustOccurrenceInput = {
  rrule: string
  dtstart: number
  timezone?: string | null
}

export function toRustAutomationRunSummary(
  run: Pick<AutomationRun, 'id' | 'status' | 'trigger' | 'errorCode' | 'event' | 'eventKeys'>
): RustAutomationRunSummary {
  return {
    id: run.id,
    status: run.status,
    trigger: run.trigger,
    ...(run.errorCode ? { errorCode: run.errorCode } : {}),
    ...(run.event?.key ? { eventKey: run.event.key } : {}),
    ...(run.event?.occurredAt !== undefined ? { eventOccurredAt: run.event.occurredAt } : {}),
    ...(run.eventKeys?.length ? { eventKeys: [...run.eventKeys] } : {})
  }
}

export function toRustAutomationTriggerRule(
  trigger: AutomationEventTrigger
): RustAutomationTriggerRule {
  const base: RustAutomationTriggerRule = {
    id: trigger.id,
    source: trigger.source,
    event: trigger.event
  }
  if ('in' in trigger && trigger.in) {
    base.in = [...trigger.in]
  }
  if ('textContains' in trigger && trigger.textContains !== undefined) {
    base.textContains = trigger.textContains
  }
  if ('label' in trigger && trigger.label !== undefined) {
    base.label = trigger.label
  }
  if ('run' in trigger && trigger.run !== undefined) {
    base.run = trigger.run
  }
  if ('subject' in trigger && trigger.subject !== undefined) {
    base.subject = trigger.subject
  }
  if ('from' in trigger && trigger.from) {
    base.from = [...trigger.from]
  }
  if ('onOwnerMessage' in trigger && trigger.onOwnerMessage) {
    base.onOwnerMessage = true
  }
  if ('fromOwner' in trigger && trigger.fromOwner) {
    base.fromOwner = true
  }
  return base
}

export function toRustAutomationEventCandidate(
  event: AutomationRunEvent
): RustAutomationEventCandidate {
  return {
    triggerId: event.triggerId,
    source: event.source,
    event: event.event,
    key: event.key,
    occurredAt: event.occurredAt,
    ...(event.subject !== undefined ? { subject: event.subject } : {}),
    ...(event.actorId !== undefined ? { actorId: event.actorId } : {}),
    ...(event.fromOwner ? { fromOwner: true } : {}),
    ...(event.place !== undefined ? { place: event.place } : {}),
    ...(event.text !== undefined ? { text: event.text } : {})
  }
}

export function toRustDueRunWindowInput(input: {
  automation: Pick<
    Automation,
    | 'enabled'
    | 'createdAt'
    | 'nextRunAt'
    | 'dtstart'
    | 'rrule'
    | 'timezone'
    | 'timezoneExplicit'
    | 'missedRunGraceMinutes'
    | 'once'
  >
  runs: readonly Pick<
    AutomationRun,
    'id' | 'status' | 'trigger' | 'errorCode' | 'event' | 'eventKeys'
  >[]
  now: number
  wakeGateDelayMs?: number
}): RustDueRunWindowInput {
  const { automation, runs, now, wakeGateDelayMs } = input
  const effectiveTimezone = automation.timezoneExplicit ? automation.timezone : undefined
  return {
    enabled: automation.enabled,
    createdAt: automation.createdAt,
    nextRunAt: automation.nextRunAt,
    dtstart: automation.dtstart,
    rrule: automation.rrule,
    ...(effectiveTimezone ? { timezone: effectiveTimezone } : {}),
    missedRunGraceMinutes: automation.missedRunGraceMinutes,
    ...(automation.once ? { once: automation.once } : {}),
    runs: runs.map(toRustAutomationRunSummary),
    now,
    ...(wakeGateDelayMs !== undefined ? { wakeGateDelayMs } : {})
  }
}
