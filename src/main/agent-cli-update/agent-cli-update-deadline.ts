// Shared deadline helpers so every update step shares one hard total budget.

export class AgentCliUpdateTimeoutError extends Error {
  constructor(label: string) {
    super(`${label} timed out.`)
    this.name = 'TimeoutError'
  }
}

export function remainingBudgetMs(deadlineMs?: number, now = Date.now()): number {
  return deadlineMs === undefined ? Number.POSITIVE_INFINITY : Math.max(0, deadlineMs - now)
}

/** Step timeout capped by the remaining total budget: `Math.min(stepTimeoutMs, remainingBudgetMs)`. */
export function boundedStepTimeoutMs(stepTimeoutMs: number, deadlineMs?: number): number {
  if (deadlineMs === undefined) {
    return stepTimeoutMs
  }
  return Math.max(0, Math.min(stepTimeoutMs, deadlineMs - Date.now()))
}

/** Races a promise against the step deadline capped by the total budget. */
export async function withStepDeadline<T>(
  promise: Promise<T>,
  stepTimeoutMs: number,
  deadlineMs: number | undefined,
  label: string
): Promise<T> {
  const timeoutMs = boundedStepTimeoutMs(stepTimeoutMs, deadlineMs)
  if (!Number.isFinite(timeoutMs)) {
    return promise
  }
  if (timeoutMs <= 0) {
    void promise.catch(() => undefined)
    throw new AgentCliUpdateTimeoutError(label)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new AgentCliUpdateTimeoutError(label)), timeoutMs)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}
