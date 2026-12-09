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

// Offline fallback for records without names. New names are learned from the scanned metadata.
export const ANTIGRAVITY_MODEL_IDS: Record<number, string> = {
  246: 'gemini-2.5-pro',
  312: 'gemini-2.5-flash',
  313: 'gemini-2.5-flash-thinking',
  329: 'gemini-2.5-flash-thinking',
  330: 'gemini-2.5-flash-lite',
  281: 'claude-sonnet-4',
  282: 'claude-sonnet-4',
  290: 'claude-opus-4',
  291: 'claude-opus-4',
  333: 'claude-sonnet-4-5',
  334: 'claude-sonnet-4-5',
  340: 'claude-haiku-4-5',
  341: 'claude-haiku-4-5',
  342: 'gpt-oss-120b-medium',
  1026: 'claude-opus-4-6',
  1035: 'claude-sonnet-4-6',
  1016: 'gemini-3.1-pro',
  1036: 'gemini-3.1-pro',
  1037: 'gemini-3.1-pro',
  1018: 'gemini-3-flash-preview',
  1084: 'gemini-3-flash-preview',
  1047: 'gemini-3-flash-preview',
  1020: 'gemini-3.5-flash-medium',
  1021: 'gemini-3.1-flash-image',
  1050: 'gemini-3.1-flash-lite',
  1071: 'gemini-3.6-flash-high',
  1072: 'gemini-3.6-flash-medium',
  1073: 'gemini-3.6-flash-low',
  1132: 'gemini-3.5-flash-high',
  1133: 'gemini-3.5-flash-high',
  1187: 'gemini-3.5-flash-extra-low',
  1196: 'gemini-3.6-flash',
  1266: 'gemini-3.6-flash',
  1298: 'gemini-3.7-flash-high',
  1299: 'gemini-3.7-flash-medium',
  1300: 'gemini-3.7-flash-low',
  1301: 'gemini-3.7-flash-tiered',
  1318: 'gemini-3.8-flash-high',
  1319: 'gemini-3.8-flash-medium',
  1320: 'gemini-3.8-flash-low',
  1322: 'gemini-3.8-flash-tiered',
  1402: 'claude-opus-5-5',
  1417: 'gemini-4-argon',
  1418: 'gemini-4-argon',
  1419: 'gemini-4-argon',
  1427: 'gemini-4-carbon',
  1437: 'gemini-4-carbon',
  1525: 'gemini-4-hydrogen',
  1526: 'gemini-4-hydrogen',
  1527: 'gemini-4-hydrogen',
  1532: 'gemini-4-neon',
  1533: 'gemini-4-neon',
  1537: 'gemini-pro-orchestrator-neon',
  1667: 'gemini-pro-orchestrator',
  1669: 'gemini-4-hydrogen-orchestrator',
  1681: 'gemini-pro-orchestrator-argon'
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

export function withAntigravityRateModel(record: AntigravityUsageRecord): AntigravityUsageRecord {
  const rateModel = antigravityRateModel(record.model)
  return rateModel === record.model ? record : { ...record, rateModel }
}

export function isConcreteAntigravityModel(model: string): boolean {
  return (
    /^(?:gemini-\d|claude-(?:sonnet|opus|haiku)-\d|gpt-)/.test(model) &&
    !/^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/.test(model)
  )
}

export function rememberAntigravityModel(
  models: Map<number, string | null>,
  id: number,
  model: string | null
): void {
  const previous = models.get(id)
  if (previous === undefined) {
    models.set(id, model)
  } else if (
    previous !== model &&
    (previous === null ||
      model === null ||
      antigravityRateModel(previous) !== antigravityRateModel(model))
  ) {
    models.set(id, null)
  }
}
