import { afterEach, expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import { agentSessionFailureWords } from '../../../shared/agent-session/failures/agent-session-failure-words'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { usageLimitContinueMutation } from '../agent-session-wire/recovery/structured-agent-session-usage-limit-continue-message'
import { usageLimitCutDisposition } from '../agent-session-wire/recovery/structured-agent-session-usage-limit-disposition'
import { insertJournalDomainImportedSubmission } from './journal-domain-import-submissions'
import { messageFixture, target } from './journal-sql-message.test-fixture'
import { JournalSqlScope } from './journal-sql-scope'
import { JournalSqlStatusContext } from './journal-sql-status-context'
import { readJournalSqlUsageLimitCut } from './journal-sql-status-cuts'

const NOW = 1_800_000_000_000
const RESET = NOW + 60_000
const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

function chainFixture(reset: number | undefined) {
  const fixture = messageFixture()
  cleanups.push(() => fixture.db.close())
  let sequence = 10
  const turn = (index: number, userItemId?: string) => {
    const itemId = `turn-${index}`
    fixture.seedItem({
      itemId,
      revision: 0,
      sequence: ++sequence,
      observedAt: NOW,
      turnScope: { kind: 'thread' },
      body: {
        kind: 'turn',
        turnId: itemId,
        ...(userItemId ? { userItemId } : {}),
        state: 'completed',
        outcome: 'failure',
        startedAt: NOW,
        completedAt: NOW
      }
    })
    fixture.seedItem({
      itemId: `limit-${index}`,
      revision: 0,
      sequence: ++sequence,
      observedAt: NOW,
      turnScope: { kind: 'turn', turnItemId: itemId },
      body: {
        kind: 'status',
        ...agentSessionFailureWords(
          {
            kind: 'usageReserveReached',
            usageLimit: reset === undefined ? {} : { resetsAt: reset }
          },
          { surface: 'row' }
        )
      }
    })
  }
  const send = (clientMessageId: string, body: AgentJournalMessageItem) => {
    const itemId = agentJournalSubmissionKey(clientMessageId)
    const at = ++sequence
    fixture.seedItem({
      itemId,
      revision: 0,
      sequence: at,
      observedAt: NOW,
      turnScope: { kind: 'thread' },
      body
    })
    insertJournalDomainImportedSubmission(fixture.db, target, {
      submission: {
        clientMessageId,
        fence: 1,
        payloadFingerprint: agentSessionSendBodyFingerprint(target.sessionId, body),
        dispatchState: 'accepted',
        providerItemId: itemId,
        reason: null,
        resolvedAt: NOW,
        submittedAt: NOW,
        submittedSequence: at,
        acceptedSequence: at,
        handoverRecorded: true,
        origin: 'host'
      },
      sequence: at,
      index: 0,
      ordinal: at,
      candidate: true,
      admittedPersonal: false,
      echoObserved: false,
      admission: {
        body,
        providerHandle: null,
        fence: 1,
        scope: null,
        familyId: null,
        origin: 'host',
        sourceKind: 'user',
        options: null
      },
      handover: null,
      handoverPlace: null,
      carries: [],
      rejection: null,
      presentationMember: false,
      normalizedHandOff: false,
      ended: true
    })
    return itemId
  }
  turn(0)
  return {
    turn,
    send,
    read: () =>
      readJournalSqlUsageLimitCut(
        new JournalSqlStatusContext(new JournalSqlScope(fixture.db, target.sessionId, target.epoch))
      )
  }
}

it.each([
  { name: 'known reset', reset: RESET, firstTag: 'e50b684f9fb62b08' },
  { name: 'unknown reset', reset: undefined, firstTag: '914ee79805210b16' }
])('keeps the five-continue limit after SQL recovery for a $name', async ({ reset, firstTag }) => {
  const fixture = chainFixture(reset)
  expect(fixture.read()?.chain).toBe(0)
  for (let index = 1; index <= 6; index++) {
    const cut = {
      turnItemId: `turn-${index - 1}`,
      resetsAt: reset ?? NOW + index * 60_000,
      ...(reset === undefined ? { resetFromSwitch: true as const } : {})
    }
    const mutation = await usageLimitContinueMutation({
      sessionId: target.sessionId,
      cut,
      at: NOW + index * 60_000,
      expectedRuntimeFence: 1
    })
    if (index === 1) {
      expect(mutation.envelope.clientOperationId.split('-')[1]?.slice(0, 16)).toBe(firstTag)
    }
    fixture.turn(index, fixture.send(mutation.envelope.clientOperationId, mutation.body))
    const recovered = fixture.read()
    expect(recovered?.chain).toBe([1, 2, 3, 4, 5, 5][index - 1])
    expect(
      usageLimitCutDisposition({
        cut: recovered,
        turnItemId: `turn-${index}`,
        continuable: true,
        cancel: undefined,
        attempt: undefined
      })
    ).toBe(index < 5 ? 'pending' : 'ended')
  }
})

it('does not join a continuation tagged for another resetless cut', async () => {
  const fixture = chainFixture(undefined)
  const mutation = await usageLimitContinueMutation({
    sessionId: target.sessionId,
    cut: { turnItemId: 'unrelated-turn' },
    at: NOW,
    expectedRuntimeFence: 1
  })
  fixture.turn(1, fixture.send(mutation.envelope.clientOperationId, mutation.body))
  expect(fixture.read()?.chain).toBe(0)
})
