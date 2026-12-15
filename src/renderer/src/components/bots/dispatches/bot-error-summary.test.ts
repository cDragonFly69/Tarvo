import { describe, it, expect } from 'vitest'
import { botErrorSummary } from './bot-error-summary'

describe('Bot error disclosure', () => {
  it('keeps the question outside a diagnostic and preserves the verbatim log', () => {
    const question = '看看这个报错。\n'
    const log =
      'Codex is retrying: Reconnecting… 5/5\nunexpected status 502 Bad Gateway\nresponseStreamDisconnected'
    expect(botErrorSummary(question + log)).toEqual({
      prefix: question,
      summary: '502 Bad Gateway · 5/5',
      suffix: '',
      original: log
    })
    const suffix = '\n\n为什么会断线？'
    expect(botErrorSummary(log + suffix)?.suffix).toBe(suffix)
    expect(botErrorSummary('Error handling\n'.repeat(40))).toBeNull()
    expect(botErrorSummary('502 Bad Gateway')).toBeNull()
    expect(botErrorSummary('正常内容\n'.repeat(80))).toBeNull()
  })
})
