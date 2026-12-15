import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAntigravityUsageStdout } from './providers/antigravity/antigravity-usage-response'
import { parseMuseUsageStdout } from './providers/muse/muse-usage-response'
import {
  isOpenCodeGoExplicitNoAccessPayload,
  parseOpenCodeGoBillingStatusPayload,
  parseOpenCodeGoUsageApiPayload
} from './providers/opencode-go/opencode-go-status-parsing'
import { mapKimiUsageResponse } from './providers/kimi/kimi-usage-mapping'
import {
  mapCursorUsageSummary,
  parseCursorUsageSummary
} from './providers/cursor/cursor-usage-mapping'
import { mergedAgentModelCatalogModels } from '../native-chat/agent-model-catalog/agent-model-catalog-models'
import { configuredCatalogChoice } from '../native-chat/agent-model-catalog/agent-model-catalog-configured-row'
import {
  configuredCatalogChoiceViaRust,
  isOpenCodeGoNoAccessViaRust,
  mapCursorUsageSummaryViaRust,
  mapKimiUsageViaRust,
  mergeModelCatalogViaRust,
  normalizeModelCatalogViaRust,
  parseAntigravityUsageViaRust,
  parseMuseUsageViaRust,
  parseOpenCodeGoBillingViaRust,
  parseOpenCodeGoUsageViaRust
} from './rust-quota-catalog-client'

const rustBinaryPath = join(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

const hasRustBinary = existsSync(rustBinaryPath)

describe('RustQuotaCatalogClient explicit failure', () => {
  it('fails explicitly when the tavro-rust binary is missing without falling back to TS', async () => {
    await expect(
      parseAntigravityUsageViaRust('{"status":"SUCCESS"}', 1000, {
        executable: '/nonexistent/tavro-rust-binary'
      })
    ).rejects.toThrow()
  })
})

describe.runIf(hasRustBinary)('RustQuotaCatalogClient real tavro-rust E2E & parity', () => {
  it('matches TS parseAntigravityUsageStdout including U+0085 whitespace boundary', async () => {
    const reply = JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                {
                  id: 'g-weekly',
                  name: 'Weekly Limit',
                  window: 'weekly',
                  remaining_fraction: 0.75,
                  reset_time: '2026-10-18T10:19:51Z'
                },
                {
                  id: 'g-5h',
                  name: '5h Limit',
                  window: '5h',
                  remaining_fraction: 0.4,
                  reset_time: '2026-10-14T11:34:51Z'
                }
              ]
            }
          ]
        }
      }
    })
    const rustResult = await parseAntigravityUsageViaRust(reply, 1234, {
      executable: rustBinaryPath
    })
    expect(rustResult).toEqual(await parseAntigravityUsageStdout(reply, 1234))

    const nelWrapped = `\u0085${reply}`
    expect(
      await parseAntigravityUsageViaRust(nelWrapped, 1234, { executable: rustBinaryPath })
    ).toBeNull()
    expect(await parseAntigravityUsageStdout(nelWrapped, 1234)).toBeNull()
  })

  it('matches TS parseMuseUsageStdout for ok and no-allowance payloads', async () => {
    const okPayload = JSON.stringify({
      schemaVersion: 1,
      allowance: {
        tier: 'pro',
        window: { usedPercent: 42.5, resetsAtMs: 1791977691000 },
        weekly: { usedPercent: 120 }
      }
    })
    expect(await parseMuseUsageViaRust(okPayload, 999, { executable: rustBinaryPath })).toEqual(
      parseMuseUsageStdout(okPayload, 999)
    )

    const noAllowance = JSON.stringify({
      schemaVersion: 1,
      allowance: null,
      reason: 'api_key'
    })
    expect(await parseMuseUsageViaRust(noAllowance, 999, { executable: rustBinaryPath })).toEqual(
      parseMuseUsageStdout(noAllowance, 999)
    )
  })

  it('matches TS OpenCode Go usage, billing, and no-access parsers', async () => {
    const usageBody = JSON.stringify({
      usage: {
        rolling: { percent: 12.5, resetsAt: '2026-11-27T00:00:00.000Z' },
        weekly: { percent: 40, resetsAt: '2026-12-01T00:00:00.000Z' },
        monthly: { percent: 7, resetsAt: '2026-12-26T00:00:00.000Z' }
      }
    })
    expect(await parseOpenCodeGoUsageViaRust(usageBody, { executable: rustBinaryPath })).toEqual(
      parseOpenCodeGoUsageApiPayload(usageBody)
    )

    const billingBody = JSON.stringify({
      billingMode: 'prepaid',
      mode: 'pay-as-you-go',
      balanceMicroCents: '250000000'
    })
    expect(
      await parseOpenCodeGoBillingViaRust(billingBody, { executable: rustBinaryPath })
    ).toEqual(parseOpenCodeGoBillingStatusPayload(billingBody))

    expect(
      await isOpenCodeGoNoAccessViaRust('{"access":null}', { executable: rustBinaryPath })
    ).toBe(isOpenCodeGoExplicitNoAccessPayload('{"access":null}'))
  })

  it('matches TS Kimi and Cursor quota mappers', async () => {
    const kimiPayload = {
      usage: { limit: 100, used: 25, resetTime: '2026-12-20T00:00:00Z' },
      limits: [
        {
          window: { duration: 5, timeUnit: 'HOUR' },
          detail: { limit: 10, remaining: 3, resetAt: '2026-12-15T12:00:00Z' }
        }
      ],
      usages: {
        limit_month_total: { used_ratio: 0.5, reset_time: '2027-01-01T00:00:00Z' }
      }
    }
    const rustKimi = await mapKimiUsageViaRust(kimiPayload, 5000, { executable: rustBinaryPath })
    const tsKimi = mapKimiUsageResponse(kimiPayload)
    expect(rustKimi).toEqual({ ...tsKimi, updatedAt: 5000 })

    const cursorPayload = {
      billingCycleStart: 1700000000,
      billingCycleEnd: 1702592000,
      membershipType: 'pro',
      isUnlimited: false,
      individualUsage: {
        plan: { enabled: true, used: 50, limit: 200, autoPercentUsed: 15, apiPercentUsed: 5 },
        onDemand: { enabled: true, used: 10, limit: 100 }
      }
    }
    const rustCursor = await mapCursorUsageSummaryViaRust(cursorPayload, {
      executable: rustBinaryPath
    })
    const tsCursor = mapCursorUsageSummary(parseCursorUsageSummary(cursorPayload))
    expect(rustCursor).toEqual(tsCursor)
  })

  it('normalizes, deduplicates, merges model catalogs and resolves configured choices', async () => {
    const normalized = await normalizeModelCatalogViaRust(
      [
        {
          id: '  claude-sonnet-4  ',
          label: '  Claude Sonnet 4  ',
          isDefault: false,
          efforts: [
            { value: 'low', label: 'Low' },
            { value: 'low', label: 'Low' },
            { value: 'high', label: 'High' }
          ]
        },
        {
          id: 'claude-sonnet-4',
          label: 'Duplicate',
          isDefault: false,
          efforts: [{ value: 'medium', label: 'Medium' }]
        },
        {
          id: '   ',
          label: 'Empty',
          isDefault: false,
          efforts: []
        }
      ],
      { executable: rustBinaryPath }
    )
    expect(normalized).toHaveLength(1)
    expect(normalized[0]?.id).toBe('claude-sonnet-4')
    expect(normalized[0]?.label).toBe('Claude Sonnet 4')
    expect(normalized[0]?.efforts).toHaveLength(2)

    const discovered = {
      at: 100,
      origin: 'probe' as const,
      models: [
        {
          id: 'm1',
          label: 'Model 1',
          isDefault: true,
          efforts: [
            { value: 'low', label: 'Low' },
            { value: 'high', label: 'High' }
          ]
        },
        {
          id: 'm2',
          label: 'Model 2',
          isDefault: false,
          resolvedModel: 'm1',
          efforts: [{ value: 'medium', label: 'Medium' }]
        }
      ]
    }
    const live = {
      at: 200,
      origin: 'live-session' as const,
      models: [
        { id: 'm1', label: 'Model 1', isDefault: false, efforts: [] },
        {
          id: 'm2',
          label: 'Model 2',
          isDefault: false,
          resolvedModel: 'm1',
          efforts: [{ value: 'medium', label: 'Medium' }]
        }
      ]
    }
    const configured = { modelId: 'm1', sameModelIds: ['m2'], effort: 'high', at: 100 }
    const rustMerged = await mergeModelCatalogViaRust(
      { discovered, live, configured, modelSpecificEfforts: false },
      { executable: rustBinaryPath }
    )
    const tsMerged = mergedAgentModelCatalogModels(discovered, live, configured, false)
    expect(rustMerged).toEqual(tsMerged)

    const rustChoice = await configuredCatalogChoiceViaRust(discovered.models, 'm2', {
      executable: rustBinaryPath
    })
    expect(rustChoice).toEqual(configuredCatalogChoice(discovered.models, 'm2'))
  })
})
