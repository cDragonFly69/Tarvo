import { homedir, hostname, userInfo } from 'node:os'
import { expandSshConfigIncludesViaRust } from './rust-remote-ssh-protocol-bridge'

export async function expandSshConfigIncludes(configPath: string): Promise<string> {
  const home = homedir()
  const localHostname = hostname()
  const result = await expandSshConfigIncludesViaRust({
    configPath,
    home,
    username: getCurrentUser(),
    uid: getCurrentUid(),
    hostname: localHostname,
    shortHostname: localHostname.split('.')[0] || localHostname,
    env: collectProcessEnv()
  })

  for (const warning of result.warnings) {
    console.warn(warning)
  }

  return result.text
}

function collectProcessEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  return env
}

function getCurrentUid(): string | undefined {
  try {
    const info = userInfo()
    if (typeof info.uid === 'number' && info.uid >= 0) {
      return String(info.uid)
    }
  } catch {
    return undefined
  }

  if (typeof process.getuid === 'function') {
    try {
      return String(process.getuid())
    } catch {
      return undefined
    }
  }

  return undefined
}

function getCurrentUser(): string {
  try {
    const info = userInfo()
    if (info.username) {
      return info.username
    }
  } catch {
    // Fall back to environment variables below.
  }

  return process.env.USER ?? process.env.USERNAME ?? ''
}
