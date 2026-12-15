import { describe, expect, it } from 'vitest'
import { BotItemsOwnerQuotaFallback } from './bots-items-params'

const valid = {
  botId: 'bot-1',
  item: 'uid-1',
  dispatchId: 'ctx_1',
  worktreeId: 'wt-1',
  taskTitle: 'Fix billing',
  requestId: 'req-1',
  choice: {
    agent: 'codex',
    providerId: 'account:work',
    accountId: 'work',
    model: 'gpt-5.5',
    effort: 'high'
  }
}

describe('BotItemsOwnerQuotaFallback params', () => {
  it('requires a requestId and validates the selected identifiers', () => {
    expect(BotItemsOwnerQuotaFallback.safeParse(valid).success).toBe(true)
    const { requestId: _requestId, ...withoutRequestId } = valid
    expect(BotItemsOwnerQuotaFallback.safeParse(withoutRequestId).success).toBe(false)
    expect(
      BotItemsOwnerQuotaFallback.safeParse({
        ...valid,
        choice: { ...valid.choice, model: 'gpt-5.5; rm -rf /' }
      }).success
    ).toBe(false)
    expect(
      BotItemsOwnerQuotaFallback.safeParse({
        ...valid,
        choice: { ...valid.choice, providerId: 'invalid provider' }
      }).success
    ).toBe(false)
  })
})
