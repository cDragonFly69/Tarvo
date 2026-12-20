import type { RateLimitBucket } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { RustNdjsonWorker } from '../../../rust-runtime/rust-ndjson-worker'
import { antigravityQuotaReading, parseAntigravityUsageStdout } from './antigravity-usage-response'

const LARGE_RESPONSE_CHARS = 32 * 1024
const IDLE_MS = 15_000
type Client = RustNdjsonWorker<
  { stdout: string },
  { ok: boolean; buckets: RateLimitBucket[] | null }
>
let worker: Client | undefined
let idle: NodeJS.Timeout | undefined
let pending = 0

export async function decodeAntigravityQuota(stdout: string, now: number, signal: AbortSignal) {
  // Small responses are cheaper in-process. Standalone tavrod has no bundled runtime.
  if (
    stdout.length < LARGE_RESPONSE_CHARS ||
    (!process.versions.electron && !process.env.TAVRO_RUST_RUNTIME_PATH)
  ) {
    return parseAntigravityUsageStdout(stdout, now)
  }
  clearTimeout(idle)
  pending++
  worker ??= new RustNdjsonWorker({ subcommand: 'antigravity-quota' })
  try {
    const { buckets } = await worker.request({ stdout }, signal)
    signal.throwIfAborted()
    return buckets ? antigravityQuotaReading(buckets, now) : null
  } finally {
    if (--pending === 0) {
      idle = setTimeout(() => {
        worker?.dispose()
        worker = undefined
      }, IDLE_MS)
      idle.unref()
    }
  }
}
