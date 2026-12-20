// Adapted from Pulse, Copyright (c) 2026 qunqin24, Apache-2.0.
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type {
  ProviderRateLimits,
  RateLimitBucket
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

const usageReply = lazyZodSchema(() =>
  z.object({
    status: z.literal('SUCCESS'),
    command: z.object({
      name: z.literal('usage'),
      data: z.object({
        groups: z.array(
          z.object({
            name: z.string().trim().min(1),
            buckets: z.array(
              z.object({
                id: z.string().min(1),
                name: z.string().trim().min(1).optional(),
                window: z.string(),
                remaining_fraction: z.number().finite(),
                reset_time: z.string().datetime({ offset: true }).nullable().optional()
              })
            )
          })
        )
      })
    })
  })
)

function windowMinutes(window: string): number | null {
  const normalized = window.toLowerCase()
  switch (normalized) {
    case 'daily':
      return 1_440
    case 'weekly':
      return 10_080
    case 'monthly':
      return 43_200
  }
  const match = /^(\d+)(h|d)$/.exec(normalized)
  if (!match) {
    return null
  }
  const minutes = Number(match[1]) * (match[2] === 'h' ? 60 : 1_440)
  return Number.isSafeInteger(minutes) && minutes > 0 ? minutes : null
}

/** Only structured quota buckets count; the envelope's token usage is unrelated. */
export function parseAntigravityUsageStdout(
  stdout: string,
  now: number
): ProviderRateLimits | null {
  let value: unknown
  try {
    value = JSON.parse(stdout.trim())
  } catch {
    return null
  }
  const parsed = usageReply.safeParse(value)
  if (!parsed.success) {
    return null
  }
  const buckets: RateLimitBucket[] = parsed.data.command.data.groups.flatMap((group) =>
    group.buckets
      .flatMap((bucket): RateLimitBucket[] => {
        const minutes = windowMinutes(bucket.window)
        if (minutes === null) {
          return []
        }
        const parsedReset = bucket.reset_time ? Date.parse(bucket.reset_time) : Number.NaN
        return [
          {
            name: `${group.name} · ${bucket.name ?? bucket.window}`,
            usedPercent: Math.min(100, Math.max(0, (1 - bucket.remaining_fraction) * 100)),
            windowMinutes: minutes,
            // An untouched bucket reports the Unix epoch: its window has not started.
            resetsAt: Number.isFinite(parsedReset) && parsedReset > 0 ? parsedReset : null,
            resetDescription: null
          }
        ]
      })
      .sort((left, right) => left.windowMinutes - right.windowMinutes)
  )
  return antigravityQuotaReading(buckets, now)
}

export function antigravityQuotaReading(
  buckets: RateLimitBucket[],
  now: number
): ProviderRateLimits {
  return {
    provider: 'antigravity',
    session: null,
    weekly: null,
    buckets,
    updatedAt: now,
    status: buckets.length ? 'ok' : 'unavailable',
    error: buckets.length ? null : 'Antigravity did not report any supported quota windows.',
    usageMetadata: {
      source: 'cli',
      attemptedSources: ['cli'],
      ...(!buckets.length ? { failureKind: 'usage-unavailable' as const } : {})
    }
  }
}
