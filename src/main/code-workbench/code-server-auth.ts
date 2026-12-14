import { request } from 'node:http'
import type { Cookies } from 'electron'
import { rustParseCodeAuthCookie } from './rust-code-workbench-client'

const LOGIN_TIMEOUT_MS = 10_000

export type CodeAuthCookie = { name: string; value: string }

export function parseCodeAuthCookie(headers: readonly string[]): CodeAuthCookie {
  return rustParseCodeAuthCookie(headers)
}

export function loginCodeServer(
  origin: string,
  password: string,
  signal: AbortSignal
): Promise<CodeAuthCookie> {
  const url = new URL('/login', origin)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) {
    return Promise.reject(new Error('Code authentication requires a local server.'))
  }
  const body = new URLSearchParams({ password, base: '/' }).toString()
  return new Promise((resolve, reject) => {
    const pending = request(
      url,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          Origin: origin
        }
      },
      (response) => {
        response.resume()
        if (response.statusCode !== 302 && response.statusCode !== 200) {
          reject(new Error(`Local Code authentication failed (HTTP ${response.statusCode}).`))
          return
        }
        try {
          resolve(parseCodeAuthCookie(response.headers['set-cookie'] ?? []))
        } catch (error) {
          reject(error)
        }
      }
    )
    pending.setTimeout(LOGIN_TIMEOUT_MS, () =>
      pending.destroy(new Error('Local Code login timed out.'))
    )
    pending.once('error', () => reject(new Error('Could not authenticate the local Code server.')))
    pending.end(body)
  })
}

export async function installCodeAuthCookie(
  cookies: Pick<Cookies, 'set' | 'get' | 'remove'>,
  origin: string,
  cookie: CodeAuthCookie
): Promise<() => Promise<void>> {
  await cookies.set({
    url: origin,
    name: cookie.name,
    value: cookie.value,
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'no_restriction'
  })
  return async () => {
    const live = await cookies.get({ url: origin, name: cookie.name })
    // An old session's cleanup cannot erase a newer authenticated session on this loopback host.
    if (live.some((entry) => entry.value === cookie.value)) {
      await cookies.remove(origin, cookie.name)
    }
  }
}
