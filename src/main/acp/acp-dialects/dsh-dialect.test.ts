import { describe, expect, it } from 'vitest'
import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import { DSH_ACP_DIALECT } from './dsh-dialect'

describe('DSH_ACP_DIALECT', () => {
  it('normalizes command fields without losing original rawInput or rawOutput details', () => {
    const update: ToolCallUpdate = {
      toolCallId: 'dsh-1',
      kind: 'execute',
      status: 'completed',
      rawInput: {
        cmd: 'pnpm test',
        working_dir: '/repo',
        timeoutMs: 30000,
        env: { CI: '1' }
      },
      rawOutput: {
        combined_output: 'ok',
        exit_code: 0,
        stderr: 'warn: deprecated',
        truncated: true
      }
    }

    const normalized = DSH_ACP_DIALECT.normalizeToolUpdate?.(update)
    expect(normalized?.rawInput).toEqual({
      cmd: 'pnpm test',
      working_dir: '/repo',
      timeoutMs: 30000,
      env: { CI: '1' },
      command: 'pnpm test',
      cwd: '/repo'
    })
    expect(normalized?.rawOutput).toEqual({
      combined_output: 'ok',
      exit_code: 0,
      stderr: 'warn: deprecated',
      truncated: true,
      stdout: 'ok',
      exitCode: 0
    })
  })

  it('translates CC Switch slash model IDs to DSH ACP JSON tuples when listed', () => {
    const listed = ['["deepseek-official","deepseek-flash"]', '["kernex","deepseek-flash"]']
    expect(DSH_ACP_DIALECT.unlistedChatModel?.('kernex/deepseek-flash', listed)).toEqual({
      model: '["kernex","deepseek-flash"]'
    })
    expect(DSH_ACP_DIALECT.unlistedChatModel?.('missing/deepseek-flash', listed)).toBeNull()
  })
})
