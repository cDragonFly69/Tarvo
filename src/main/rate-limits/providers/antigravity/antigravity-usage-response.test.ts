import { describe, expect, it } from 'vitest'
import { parseAntigravityUsageStdout } from './antigravity-usage-response'

// Pulse's Apache-2.0 antigravity-cli-usage.json, reduced to the quota contract.
const reply = {
  status: 'SUCCESS',
  usage: { input_tokens: 123, total_tokens: 456 },
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0.75,
              reset_time: '2026-10-18T10:19:51Z'
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 0.4,
              reset_time: '2026-10-14T11:34:51Z'
            }
          ]
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            {
              id: '3p-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 1,
              reset_time: '2026-10-21T06:34:51Z'
            },
            {
              id: '3p-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1,
              reset_time: '2026-10-14T11:34:51Z'
            }
          ]
        }
      ]
    }
  }
}

describe('official Antigravity quota response', () => {
  it('keeps independent model groups, converts remaining to used and ignores token usage', async () => {
    const reading = await parseAntigravityUsageStdout(JSON.stringify(reply), 1234)
    expect(reading).toMatchObject({
      provider: 'antigravity',
      session: null,
      weekly: null,
      status: 'ok',
      updatedAt: 1234,
      buckets: [
        {
          name: 'Gemini Models · Five Hour Limit Remaining',
          usedPercent: 60,
          windowMinutes: 300,
          resetsAt: 1791977691000
        },
        {
          name: 'Gemini Models · Weekly Limit Remaining',
          usedPercent: 25,
          windowMinutes: 10080,
          resetsAt: 1792318791000
        },
        {
          name: 'Claude and GPT models · Five Hour Limit Remaining',
          usedPercent: 0,
          windowMinutes: 300,
          resetsAt: 1791977691000
        },
        {
          name: 'Claude and GPT models · Weekly Limit Remaining',
          usedPercent: 0,
          windowMinutes: 10080,
          resetsAt: 1792564491000
        }
      ]
    })
    expect(reading?.planType).toBeUndefined()
    expect(reading?.extraUsage).toBeUndefined()
  })

  it('rejects another command or malformed structured data instead of reading rounded response text', async () => {
    await expect(
      parseAntigravityUsageStdout(JSON.stringify({ ...reply, status: 'ERROR' }), 1)
    ).resolves.toBeNull()
    await expect(
      parseAntigravityUsageStdout(
        JSON.stringify({ ...reply, command: { ...reply.command, name: 'credits' } }),
        1
      )
    ).resolves.toBeNull()
    await expect(
      parseAntigravityUsageStdout(
        JSON.stringify({
          ...reply,
          command: {
            ...reply.command,
            data: {
              groups: [
                {
                  name: 'Gemini Models',
                  buckets: [{ id: 'a', window: '5h', remaining_fraction: '0.5' }]
                }
              ]
            }
          }
        }),
        1
      )
    ).resolves.toBeNull()
  })

  it.each(['rolling', '__proto__'])(
    'does not invent a duration for an unknown quota window: %s',
    async (window) => {
      const response = {
        status: 'SUCCESS',
        command: {
          name: 'usage',
          data: {
            groups: [
              {
                name: 'Gemini Models',
                buckets: [{ id: 'a', window, remaining_fraction: 0.5 }]
              }
            ]
          }
        }
      }
      await expect(parseAntigravityUsageStdout(JSON.stringify(response), 1)).resolves.toMatchObject(
        {
          status: 'unavailable',
          session: null,
          weekly: null,
          buckets: []
        }
      )
    }
  )
})
