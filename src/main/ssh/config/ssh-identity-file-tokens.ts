import { homedir, hostname, userInfo } from 'node:os'
import { expandIdentityFileTokensViaRust } from './rust-remote-ssh-protocol-bridge'

// OpenSSH expands %d/%u from the passwd entry, which can differ from HOME.
function localUserInfo(): { homedir: string; username: string } | undefined {
  try {
    return userInfo()
  } catch {
    return undefined
  }
}

function collectReferencedEnv(value: string): Record<string, string> {
  const env: Record<string, string> = {}
  if (!value.includes('${')) {
    return env
  }
  for (const [key, val] of Object.entries(process.env)) {
    if (val !== undefined) {
      env[key] = val
    }
  }
  return env
}

/** ssh -G prints IdentityFile `%x` and `${NAME}` raw (OpenSSH expands them at connect time), e.g. `%d/key.pem`. */
export function expandIdentityFileTokens(
  value: string,
  resolved: ReadonlyMap<string, string>
): string {
  if (!value.includes('%') && !value.includes('${')) {
    return value
  }
  const info = localUserInfo()
  const localHostname = hostname()
  const uid = process.getuid?.()
  return expandIdentityFileTokensViaRust(value, {
    home: info?.homedir || homedir(),
    username: info?.username || process.env.USER || process.env.USERNAME || undefined,
    uid: uid === undefined ? undefined : String(uid),
    hostname: localHostname,
    shortHostname: localHostname.split('.')[0],
    resolvedHostname: resolved.get('hostname'),
    resolvedHost: resolved.get('host'),
    resolvedPort: resolved.get('port'),
    resolvedUser: resolved.get('user'),
    env: collectReferencedEnv(value)
  })
}
