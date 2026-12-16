export type AgentCliUpdateRunningProgress = {
  percent: number
  stage?: string
  downloadedBytes?: number
  totalBytes?: number
}

/** Reads a host progress event; null when it carries no numeric percentage. */
export function readAgentCliUpdateRunningProgress(
  result: object
): AgentCliUpdateRunningProgress | null {
  const percent =
    'percent' in result && typeof result.percent === 'number' ? result.percent : undefined
  if (percent === undefined) {
    return null
  }
  const stage = 'stage' in result && typeof result.stage === 'string' ? result.stage : undefined
  const downloadedBytes =
    'downloadedBytes' in result && typeof result.downloadedBytes === 'number'
      ? result.downloadedBytes
      : undefined
  const totalBytes =
    'totalBytes' in result && typeof result.totalBytes === 'number' ? result.totalBytes : undefined
  return {
    percent,
    ...(stage ? { stage } : {}),
    ...(downloadedBytes !== undefined ? { downloadedBytes } : {}),
    ...(totalBytes !== undefined ? { totalBytes } : {})
  }
}
