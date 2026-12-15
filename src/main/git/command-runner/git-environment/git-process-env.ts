import { addWslEnvKeys } from '../../../../shared/shell/wsl/wsl-env'
import { gitCredentialPromptGuardEnv } from '../../../../shared/git/commands/git-credential-prompt-env'
import { UNTRANSLATED_GIT_OUTPUT_ENV } from '../../../../shared/git/commands/git-output-locale'
import { gitProxyEnvironment } from '../../../network/configured-proxy-child-env'

export function gitOptionalLocksDisabledEnv(
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: '0'
  }
}

/** Git 2.44+ skips partial-clone lazy fetches; older Git is refused every transport. */
export const OFFLINE_GIT_ENV = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }

/** For reads that must never reach a remote. */
export function offlineGitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const next = { ...env, ...OFFLINE_GIT_ENV }
  if (platform === 'win32') {
    addWslEnvKeys(next, Object.keys(OFFLINE_GIT_ENV))
  }
  return next
}

/** Apply the host route and pin diagnostics to English for Git parsers. */
export function untranslatedGitOutputEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const routed = env.GIT_ALLOW_PROTOCOL === 'none' ? env : gitProxyEnvironment(env)
  return { ...routed, ...UNTRANSLATED_GIT_OUTPUT_ENV }
}

export function promptGuardGitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  return gitCredentialPromptGuardEnv(untranslatedGitOutputEnv(env), platform)
}

/** Guard PTYs/hooks without locale pins, which would affect every shell child. */
export function promptGuardShellEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  return gitCredentialPromptGuardEnv(env, platform)
}

/** Prevent unattended credential prompts; preserve caller askpass/SSH overrides. */
export function nonInteractiveGitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const next = promptGuardGitEnv(env, platform)
  if (platform === 'win32') {
    // Decode wsl.exe launch errors as UTF-8 rather than its default UTF-16LE.
    next.WSL_UTF8 = '1'
  }
  if (!next.GIT_SSH_COMMAND && !next.GIT_SSH) {
    next.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes'
    if (platform === 'win32') {
      // Forward only our SSH override; caller values may be Windows-specific.
      addWslEnvKeys(next, ['GIT_SSH_COMMAND'])
    }
  }
  return next
}
