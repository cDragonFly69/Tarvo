import type {
  AiVaultPrepareSessionResumeArgs,
  AiVaultPrepareSessionResumeResult
} from '../../../../shared/ai-vault/resume/ai-vault-resume-preparation'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { CodexRuntimeHomeService } from '../../../codex-accounts/runtime-home-service'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { prepareLegacySharedCodexSessionResume } from './codex-legacy-session-resume'
import { isSystemOrLegacySharedCodexHome } from './codex-isolated-session-resume'
import {
  resolveTrustedCodexSessionResumeHome,
  trustedCodexResumeHomes
} from './codex-session-resume-home'

type CodexAiVaultRuntimeHome = Pick<
  CodexRuntimeHomeService,
  | 'isHostSystemDefaultRealHomeSelected'
  | 'resolveSelectedHostAccountCodexHomePathForResume'
  | 'getHostCodexHomePathsForSessionDiscovery'
>

type CodexAiVaultResumeOptions = {
  runtimeHome: CodexAiVaultRuntimeHome | null
  systemCodexHomePath: string | undefined
  /** Readies a home a pane will pin as CODEX_HOME instead of the selected account's. */
  preparePinnedLaunchHome: (home: string) => Promise<void>
}

export type NativeCodexResumePreparation = (
  args: AiVaultPrepareSessionResumeArgs,
  nativeSystemHomePath?: string
) => Promise<AiVaultPrepareSessionResumeResult>

/** Native adoption supplies its execution target; History keeps its configured storage target. */
export function codexAiVaultSessionResumePreparation(
  getOptions: () => CodexAiVaultResumeOptions
): NativeCodexResumePreparation {
  return (args, nativeSystemHomePath) => {
    const options = getOptions()
    return prepareCodexAiVaultSessionResume(args, {
      ...options,
      systemCodexHomePath: nativeSystemHomePath ?? options.systemCodexHomePath
    })
  }
}

/** Keeps window and serve AI Vault resumes behind the same refusing account-home gate. */
export async function prepareCodexAiVaultSessionResume(
  args: AiVaultPrepareSessionResumeArgs,
  options: CodexAiVaultResumeOptions
): Promise<AiVaultPrepareSessionResumeResult> {
  const systemDefaultSelected = options.runtimeHome?.isHostSystemDefaultRealHomeSelected() === true
  const result = await prepareLegacySharedCodexSessionResume(args, {
    isHostSystemDefaultRealHomeSelected: () => systemDefaultSelected,
    getSelectedHostAccountCodexHomePath: () =>
      options.runtimeHome?.resolveSelectedHostAccountCodexHomePathForResume() ?? null,
    systemCodexHomePath: options.systemCodexHomePath
  })
  const sourceCodexHome = args.codexHome?.trim() ?? null
  if (
    args.agent === 'codex' &&
    args.executionHostId === LOCAL_EXECUTION_HOST_ID &&
    systemDefaultSelected &&
    (sourceCodexHome === null ||
      isSystemOrLegacySharedCodexHome(sourceCodexHome, {
        systemCodexHomePath: options.systemCodexHomePath
      })) &&
    (result.useRealCodexHome || !result.substituteCodexHome)
  ) {
    // Fail closed: never let a legacy system session resume against the shared ~/.codex home.
    throw new Error(
      'Tavro could not prepare this legacy Codex session in its isolated home. Retry resume.'
    )
  }
  // Forks have no provider session to trigger spawn-time setup; ready retained row homes here.
  if (args.fork && !result.useRealCodexHome && !result.substituteCodexHome) {
    try {
      await readyForkLaunchHome(args, options)
    } catch (error) {
      // Why: hook setup is best-effort; the fork still launches without it.
      console.warn('[codex-ai-vault-resume] could not ready the fork launch home:', error)
    }
  }
  return result
}

async function readyForkLaunchHome(
  args: AiVaultPrepareSessionResumeArgs,
  options: CodexAiVaultResumeOptions
): Promise<void> {
  if (
    !options.runtimeHome ||
    !args.codexHome ||
    args.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
    parseWslUncPath(args.codexHome) !== null
  ) {
    return
  }
  // Only a home this host lists that holds this rollout: the proof a resume needs before it pins one.
  const home = resolveTrustedCodexSessionResumeHome({
    transcriptPath: args.filePath,
    trustedCodexHomes: trustedCodexResumeHomes(options.runtimeHome, getSystemCodexHomePath())
  })
  if (
    home &&
    normalizeRuntimePathForComparison(home) === normalizeRuntimePathForComparison(args.codexHome)
  ) {
    await options.preparePinnedLaunchHome(home)
  }
}
