const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** Tavro-owned env var that never collides with `~/.dsh/.credentials.yaml` `refs`. */
export const TAVRO_DSH_CC_SWITCH_API_KEY_ENV = 'TAVRO_DSH_CC_SWITCH_API_KEY'

const RESERVED_ENV_NAMES = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'PWD',
  'OLDPWD',
  'TMPDIR',
  'TMP',
  'TEMP',
  'LANG',
  'TERM',
  'COLORTERM',
  'IFS',
  'SHELLOPTS',
  'BASH_ENV',
  'ENV',
  'ZDOTDIR',
  'DSH_HOME',
  'DEEPSEEK_BASE_URL',
  'PYTHONPATH',
  'PERL5LIB',
  'SSLKEYLOGFILE',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'GIT_SSH_COMMAND',
  'SSH_AUTH_SOCK',
  'DISPLAY',
  'XAUTHORITY'
])

const RESERVED_PREFIXES = ['DYLD_', 'LD_', 'NODE_', 'TAVRO_', 'ELECTRON_', 'LC_']

/** API-key variable names only. System and process control variables stay rejected. */
export function isSafeDshApiKeyEnv(name: string | undefined): name is string {
  if (!name || !ENV_NAME.test(name)) {
    return false
  }
  const upper = name.toUpperCase()
  if (
    RESERVED_ENV_NAMES.has(upper) ||
    RESERVED_PREFIXES.some((prefix) => upper.startsWith(prefix))
  ) {
    return false
  }
  return (
    upper.startsWith('CC_SWITCH_DSH_') ||
    upper.endsWith('_API_KEY') ||
    upper.endsWith('_TOKEN') ||
    upper.endsWith('_SECRET') ||
    upper.endsWith('_KEY')
  )
}
