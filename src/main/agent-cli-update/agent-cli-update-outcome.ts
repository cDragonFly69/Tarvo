import type { AgentCliUpdateRunResult } from '../../shared/agent-launch/installation/agent-cli-update'
import { compareAppVersions } from '../../shared/app-lifecycle/identity/app-version'

const SUCCESS_OUTPUT_RE =
  /(?:update ran successfully|successfully updated|already up[- ]to[- ]date|is up to date)/i
const RESTART_REQUIRED_RE =
  /(?:please\s+)?restart\b|restart\s+to\s+apply|needs?\s+(?:a\s+)?restart|requires?\s+(?:a\s+)?restart/i

/** Evaluates whether a finished updater run succeeded and whether the user needs to restart. */
export function evaluateAgentCliUpdateOutcome(input: {
  before: string | null
  after: string | null
  latest: string | null
  code: number | null
  stoppedBecause: string | null
  output: string
  command: string
}): AgentCliUpdateRunResult {
  const { before, after, latest, code, stoppedBecause, output, command } = input
  const cleanExit = code === 0 && stoppedBecause === null
  const reachedLatest = Boolean(after && latest && compareAppVersions(after, latest) >= 0)
  // A package manager (npm/mirror) can lag behind GitHub's newest tag: a clean upgrade or explicit
  // updater confirmation still succeeded even if `after < latest`, whereas a no-op stub (e.g. Homebrew) fails.
  const upgradedCleanly = Boolean(
    cleanExit && before && after && compareAppVersions(after, before) > 0
  )
  const confirmedSuccessInOutput = cleanExit && SUCCESS_OUTPUT_RE.test(output)
  const current =
    reachedLatest ||
    upgradedCleanly ||
    confirmedSuccessInOutput ||
    (cleanExit && !(after && latest))
  if (!current) {
    return { ok: false, output, command }
  }
  const installedVersion = after ?? before ?? null
  const registryBehindLatest = Boolean(after && latest && compareAppVersions(after, latest) < 0)
  const restartRequired = cleanExit && RESTART_REQUIRED_RE.test(output)
  return {
    ok: true,
    ...(installedVersion ? { installedVersion } : {}),
    ...(latest ? { latestVersion: latest } : {}),
    ...(registryBehindLatest ? { registryBehindLatest: true } : {}),
    ...(restartRequired ? { restartRequired: true } : {})
  }
}
