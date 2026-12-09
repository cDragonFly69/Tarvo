// Ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7
// apps/server/src/provider/Drivers/antigravityUsageReader.ts (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.

export type AntigravityTokenTotals = {
  readonly uncachedInputTokens: number
  readonly cachedInputTokens: number
  readonly cacheCreationTokens: number
  readonly outputTokens: number
  readonly reasoningTokens: number
}

export type AntigravityUsageRecord = {
  readonly provider: 'antigravity'
  readonly sessionId: string
  readonly timestampMs: number
  readonly model: string
  readonly rateModel?: string
  readonly totals: AntigravityTokenTotals
  readonly reportedCostUsd: number | null
  readonly speed: 'standard'
  readonly dedupeKey: string | null
}

export type UsageCandidate = {
  record: AntigravityUsageRecord
  modelId: number
  modelQuality: number
  keys: readonly string[]
  timestampQuality: number
}

// Effort and routing variants share the base model's price.
export function antigravityRateModel(model: string): string {
  const base = model.replace(
    /-(?:extra-low|low|medium|high|tiered|control|thinking|agent|orchestrator|trial|n|r)$/,
    ''
  )
  return /^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/.test(model)
    ? 'gemini-3.5-flash'
    : model === 'gemini-3.7-flash-safety-le'
      ? 'gemini-3.7-flash'
      : model === 'gemini-pro-orchestrator-neon'
        ? 'gemini-4-neon'
        : model === 'gemini-pro-orchestrator-argon' || model === 'gemini-pro-orchestrator-g1-pro'
          ? 'gemini-4-argon'
          : model === 'gemini-pro-orchestrator'
            ? 'gemini-4-carbon'
            : base === 'gemini-3-flash'
              ? 'gemini-3-flash-preview'
              : base
}
