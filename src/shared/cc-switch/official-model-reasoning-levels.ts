export type OfficialModelReasoningSpec = {
  levels: readonly string[]
  unavailable?: true
}

/** Normalize version/provider/relay prefixes (e.g. "openai/gpt-5.4", "us.anthropic.claude-opus-4-6") for official tier matching. */
function normalizeModelId(modelId: string): string {
  let id = modelId.trim().toLowerCase()
  id = id.replace(/^\[[^\]]+\]\s*/, '')
  const slashIndex = id.lastIndexOf('/')
  if (slashIndex !== -1) {
    id = id.slice(slashIndex + 1)
  }
  return id.replace(/^(?:us|eu|apac|global)\.(?:anthropic|openai|google|deepseek)\./, '')
}

/**
 * Official vendor-documented reasoning effort tiers by model family.
 * Used only when a provider's /models response or SDK catalog omits explicit `effort.supported_levels`.
 * Explicit provider/CC Switch declarations always take precedence.
 */
export function resolveOfficialModelReasoningLevels(
  modelId: string | undefined
): OfficialModelReasoningSpec | null {
  if (!modelId) {
    return null
  }
  const id = normalizeModelId(modelId)

  // OpenAI GPT & o-series
  if (/^gpt-4|^gpt-3\.5|^chatgpt-4o/.test(id)) {
    return { levels: [], unavailable: true }
  }
  if (/^gpt-(?:5\.[2-9]|[6-9])/.test(id)) {
    // Codex-specific checkpoints do not allow `none`; general GPT-5.2+ / GPT-6+ expose 5 official tiers.
    return id.includes('codex')
      ? { levels: ['low', 'medium', 'high', 'xhigh'] }
      : { levels: ['none', 'low', 'medium', 'high', 'xhigh'] }
  }
  if (/^gpt-5(?:\.1)?(?:-|$)/.test(id)) {
    return id.includes('codex')
      ? { levels: ['low', 'medium', 'high'] }
      : { levels: ['minimal', 'low', 'medium', 'high'] }
  }
  if (/^o(?:1|3|4)(?:-|$)|^codex-mini/.test(id)) {
    return { levels: ['low', 'medium', 'high'] }
  }

  // Anthropic Claude (supports both canonical claude-opus-4-6 and relay claude-4.6-opus forms)
  if (/^claude-3-(?:5-haiku|haiku|5-sonnet|opus|sonnet)/.test(id)) {
    return { levels: [], unavailable: true }
  }
  if (/^claude-(?:opus|sonnet)-[5-9]|^claude-[5-9](?:[.-][0-9]+)?-(?:opus|sonnet)/.test(id)) {
    return { levels: ['low', 'medium', 'high', 'xhigh', 'max'] }
  }
  if (/^claude-opus-4[.-][6-9]|^claude-4[.-][6-9]-opus/.test(id)) {
    return { levels: ['low', 'medium', 'high', 'max'] }
  }
  if (/^claude-haiku-4[.-]5|^claude-4[.-]5-haiku/.test(id)) {
    return { levels: ['off', 'low', 'medium', 'high'] }
  }
  if (
    /^claude-(?:sonnet|opus)-(?:4|[5-9])|^claude-(?:4(?:[.-][0-9]+)?|[5-9](?:\.[0-9]+)?)-(?:sonnet|opus)|^claude-3[.-]7-sonnet/.test(
      id
    )
  ) {
    return { levels: ['low', 'medium', 'high'] }
  }

  // Google Gemini
  if (/^gemini-.*image|^gemini-2\.0|^gemini-1\.5/.test(id)) {
    return { levels: [], unavailable: true }
  }
  // Gemini 4 drops `minimal`; only flagship tiers offer `xhigh`.
  if (/^gemini-4[0-9.-]*-(?:hydrogen|neon)/.test(id)) {
    return { levels: ['low', 'medium', 'high', 'xhigh'] }
  }
  if (id.startsWith('gemini-4')) {
    return { levels: ['low', 'medium', 'high'] }
  }
  if (/^gemini-(?:2\.5|3)[0-9.-]*-flash/.test(id)) {
    return { levels: ['minimal', 'low', 'medium', 'high'] }
  }
  if (/^gemini-(?:2\.5|3)/.test(id)) {
    return { levels: ['low', 'medium', 'high'] }
  }

  // DeepSeek
  if (/^deepseek-(?:flash|v4)/.test(id)) {
    return { levels: ['low', 'high', 'max'] }
  }
  if (/^deepseek-(?:chat|reasoner|r1|v3)/.test(id)) {
    return { levels: ['off', 'high'] }
  }

  // Zhipu GLM
  if (/^glm-[5-9]/.test(id)) {
    return { levels: ['low', 'high', 'max'] }
  }
  if (/^glm-4\.[5-9]/.test(id)) {
    return { levels: ['off', 'high'] }
  }

  // xAI Grok
  if (/^grok-(?:3-mini|[4-9])/.test(id)) {
    return { levels: ['low', 'high'] }
  }

  // Alibaba Qwen
  if (/^(?:qwen-?3|qwq)/.test(id)) {
    return { levels: ['off', 'low', 'medium', 'high'] }
  }

  // Moonshot Kimi
  if (/^kimi-k2(?:[.-](?:thinking|5))/.test(id)) {
    return { levels: ['low', 'medium', 'high'] }
  }
  if (id.startsWith('kimi-k2')) {
    return { levels: ['off', 'high'] }
  }

  // MiniMax
  if (/^minimax-m[2-9]/.test(id)) {
    return { levels: ['low', 'medium', 'high'] }
  }

  // ByteDance Doubao / Seed
  if (/^(?:doubao-seed|seed-1[.-][5-9]|doubao-.*thinking)/.test(id)) {
    return { levels: ['low', 'medium', 'high'] }
  }

  return null
}
