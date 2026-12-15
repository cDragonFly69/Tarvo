import { Readable, Writable } from 'node:stream'
import * as electron from 'electron'
import type { ClientRequest, ClientRequestConstructorOptions, Session } from 'electron'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import {
  getElectronProxyCredentialsForChallenge,
  hasElectronProxyCredentialsForSession
} from '../network/electron-proxy-credentials'
import { getProxySessionApplicationReadiness } from '../network/proxy-settings'

const NULL_BODY_STATUSES = [101, 204, 205, 304]

function isHttpUrl(url: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

function defaultProxySession(): Session | null {
  try {
    return electron.session.defaultSession
  } catch {
    return null
  }
}

async function hasConfiguredProxyCredentials(
  proxySession: Session,
  signal: AbortSignal | undefined
): Promise<boolean> {
  // Credentials are installed while a proxy policy applies; a cold request must wait for it.
  const readiness = getProxySessionApplicationReadiness(proxySession)
  if (readiness !== true && !(await waitForPromiseWithSignal(Promise.resolve(readiness), signal))) {
    return false
  }
  return hasElectronProxyCredentialsForSession(proxySession)
}

function attachProxyLogin(request: ClientRequest, proxySession: Session | null): void {
  if (!proxySession) {
    return
  }
  let challenged = false
  request.on('login', (authInfo, callback) => {
    // A repeat challenge means the proxy rejected the credentials; cancel rather than loop.
    const credentials = challenged
      ? null
      : getElectronProxyCredentialsForChallenge(proxySession, authInfo)
    challenged = true
    if (credentials) {
      callback(credentials.username, credentials.password)
    } else {
      callback()
    }
  })
}

/** Every main-process net.request path goes through this so local/config proxy 407 challenges are answered. */
export function createProxyLoginRequest(
  options: ClientRequestConstructorOptions,
  explicitSession?: Session | null
): ClientRequest {
  const proxySession = explicitSession ?? options.session ?? defaultProxySession()
  const request = electron.net.request(
    proxySession ? { ...options, session: proxySession } : options
  )
  attachProxyLogin(request, proxySession)
  return request
}

// Pull-driven so an unread body keeps backpressure on the native response.
function toWebBody(response: Readable): ReadableStream<Uint8Array> {
  const chunks: AsyncIterator<Uint8Array> = response[Symbol.asyncIterator]()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next()
      if (done) {
        controller.close()
      } else {
        controller.enqueue(value)
      }
    },
    cancel() {
      // Destroy directly; iterator.return() would queue behind a pending read on a stalled body.
      response.destroy()
    }
  })
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

/** Mirror Electron 43 net.fetch with proxy login support; its internal request cancels challenges without a listener. */
export function fetchWithProxyLogin(request: Request, proxySession: Session): Promise<Response> {
  const { signal } = request
  if (signal.aborted) {
    void request.body?.cancel(abortReason(signal)).catch(() => {})
    return Promise.reject(abortReason(signal))
  }
  return new Promise((resolve, reject) => {
    const origin = request.headers.get('origin') ?? undefined
    const native = createProxyLoginRequest(
      {
        method: request.method,
        url: request.url,
        origin,
        credentials:
          request.credentials === 'same-origin' && !origin ? 'include' : request.credentials,
        cache: request.cache,
        referrerPolicy: request.referrerPolicy,
        redirect: request.redirect
      },
      proxySession
    )
    let aborted = false
    signal.addEventListener(
      'abort',
      () => {
        aborted = true
        reject(abortReason(signal))
        void request.body?.cancel(abortReason(signal)).catch(() => {})
        native.abort()
      },
      { once: true }
    )
    native.on('response', (response) => {
      if (aborted) {
        return
      }
      if (!(response instanceof Readable)) {
        native.abort()
        reject(new TypeError('Electron response is not a readable stream'))
        return
      }
      const headers = new Headers()
      for (const [key, value] of Object.entries(response.headers)) {
        headers.set(key, Array.isArray(value) ? value.join(', ') : value)
      }
      const bodyless = NULL_BODY_STATUSES.includes(response.statusCode) || request.method === 'HEAD'
      resolve(
        new Response(bodyless ? null : toWebBody(response), {
          headers,
          status: response.statusCode,
          statusText: response.statusMessage
        })
      )
    })
    native.on('error', reject)
    if (request.mode && (request.mode !== 'cors' || origin)) {
      native.setHeader('Sec-Fetch-Mode', request.mode)
    }
    for (const [key, value] of request.headers) {
      native.setHeader(key, value)
    }
    if (!request.body) {
      native.end()
    } else if (native instanceof Writable) {
      void request.body.pipeTo(Writable.toWeb(native)).then(() => native.end(), reject)
    } else {
      native.abort()
      reject(new TypeError('Electron request is not a writable stream'))
    }
  })
}

/** Fetch through a session with proxy login support; no credentials keeps the plain net.fetch path. */
export async function fetchWithSessionProxyLogin(
  url: string,
  init?: RequestInit,
  explicitSession?: Session | null
): Promise<Response> {
  if (!isHttpUrl(url)) {
    return electron.net.fetch(url, init)
  }
  const proxySession = explicitSession ?? defaultProxySession()
  if (!proxySession) {
    return electron.net.fetch(url, init)
  }
  const signal = init?.signal ?? undefined
  if (!(await hasConfiguredProxyCredentials(proxySession, signal))) {
    return electron.net.fetch(url, init)
  }
  return fetchWithProxyLogin(new Request(url, init), proxySession)
}
