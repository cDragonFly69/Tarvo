/** DSH Purge：DeepSeek Harness 专用的清洗插件开关，组合进 GlobalSettings。 */
export type DshPurgeSettings = {
  /** 主开关：关闭时侧栏不出现入口，插件也不会被加载。默认关。 */
  dshPurgeEnabled: boolean
  /** 只对 `dsh`（DeepSeek Harness）智能体显示。默认 true，改 false 也不外溢给别的智能体。 */
  dshPurgeDshOnly?: boolean
  /** dsh-purge 包根；空串表示用插件内的默认探针。 */
  dshPurgePkgRoot?: string
  /** 宿主 @deepseek-ai 根；空串表示用 DSH_BASE 或自动探测。 */
  dshPurgeAiBase?: string
}

export const DSH_PURGE_DEFAULTS: Required<
  Pick<DshPurgeSettings, 'dshPurgeEnabled' | 'dshPurgeDshOnly'>
> = {
  dshPurgeEnabled: false,
  dshPurgeDshOnly: true
}

/** DeepSeek Harness 在 Tavro 里的 agent id。只认它一个。 */
export const DSH_PURGE_AGENT_ID = 'dsh'

/** 入口是否应当出现：主开关打开 + 当前会话确实是 dsh。 */
export function isDshPurgeVisible(
  settings: Partial<DshPurgeSettings> | undefined,
  agent: string | undefined
): boolean {
  return settings?.dshPurgeEnabled === true && agent === DSH_PURGE_AGENT_ID
}
