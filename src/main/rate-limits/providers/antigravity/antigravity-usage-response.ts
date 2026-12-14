// Quota contract adapted from Pulse, Copyright (c) 2026 qunqin24, Apache-2.0.
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'

const rustQuota = lazyZodSchema(() =>
  z
    .array(
      z.object({
        name: z.string(),
        usedPercent: z.number().min(0).max(100),
        windowMinutes: z.number().int().positive(),
        resetsAt: z.number().int().positive().nullable()
      })
    )
    .nullable()
)
const QUOTA_DECODE_TIMEOUT_MS = 5_000

export async function parseAntigravityUsageStdout(
  stdout: string,
  now: number,
  querySignal?: AbortSignal
): Promise<ProviderRateLimits | null> {
  const timeout = AbortSignal.timeout(QUOTA_DECODE_TIMEOUT_MS)
  const signal = querySignal ? AbortSignal.any([querySignal, timeout]) : timeout
  signal.throwIfAborted()
  const process = createRustUsageProcess({
    args: () => ['antigravity-quota'],
    label: 'Rust Antigravity quota',
    emptyResult: () => {
      throw new Error('Rust Antigravity quota returned no result.')
    },
    decode: (raw) => rustQuota.parse(JSON.parse(raw))
  })
  const cancel = (): void => {
    void process.abort()
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await process.write(JSON.stringify(stdout))
    const decoded = await process.finalize()
    signal.throwIfAborted()
    if (!decoded) {
      return null
    }
    const buckets = decoded.map((bucket) => ({ ...bucket, resetDescription: null }))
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
  } finally {
    signal.removeEventListener('abort', cancel)
    await process.abort()
  }
}
