import { dirname, join, resolve } from 'node:path'
import { SERVE_USER_DATA_PATH_ENV } from '../../../shared/remote-runtime/serve-supervisor/serve-user-data-path'
import { withoutOrcaEnvironment } from '../../../shared/product/product-environment'
import { getPlatformUserDataPath } from './metadata'

/** Dev builds read TAVRO_DEV_USER_DATA_PATH rather than --user-data-dir. */
function launchesDevApp(env: NodeJS.ProcessEnv): boolean {
  const ownEnv = withoutOrcaEnvironment(env)
  return ownEnv.TAVRO_APP_EXECUTABLE_NEEDS_APP_ROOT === '1'
}

/** Resolve absolutely: the launched child runs from the app root, not the caller’s cwd. */
export function resolveLaunchUserDataPath(env: NodeJS.ProcessEnv = process.env): string {
  const ownEnv = withoutOrcaEnvironment(env)
  const configuredPath = ownEnv.TAVRO_USER_DATA_PATH
  if (configuredPath) {
    return resolve(configuredPath)
  }
  if (launchesDevApp(env)) {
    return resolve(
      ownEnv.TAVRO_DEV_USER_DATA_PATH || join(dirname(getPlatformUserDataPath()), 'tavro-dev')
    )
  }
  return getPlatformUserDataPath()
}

/** Pin the profile through both packaged and dev entry points. */
export function pinLaunchUserDataPath(
  args: string[],
  env: NodeJS.ProcessEnv,
  userDataPath: string
): { args: string[]; env: NodeJS.ProcessEnv } {
  const pinnedEnv = withoutOrcaEnvironment({ ...env, TAVRO_USER_DATA_PATH: userDataPath })
  if (launchesDevApp(env)) {
    pinnedEnv.TAVRO_DEV_USER_DATA_PATH = userDataPath
  }
  return { args: [...args, `--user-data-dir=${userDataPath}`], env: pinnedEnv }
}

/** Serve checks this profile before acquiring its instance lock. */
export function pinServeUserDataPath(
  args: string[],
  env: NodeJS.ProcessEnv,
  userDataPath: string
): { args: string[]; env: NodeJS.ProcessEnv } {
  const pinned = pinLaunchUserDataPath(args, env, userDataPath)
  return {
    args: pinned.args,
    env: withoutOrcaEnvironment({ ...pinned.env, [SERVE_USER_DATA_PATH_ENV]: userDataPath })
  }
}
