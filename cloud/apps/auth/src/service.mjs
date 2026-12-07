import { serve } from '@hono/node-server'
import { createAuthKit } from './authkit.mjs'
import { createAuthApp } from './app.mjs'
import { createCloudTokens } from './cloud-tokens.mjs'
import { SessionStore } from './session-store.mjs'

const SHUTDOWN_TIMEOUT_MS = 10_000

export function startAuthService(config) {
  const store = new SessionStore(config)
  let server
  try {
    const provider = createAuthKit(config.workos)
    const tokens = createCloudTokens({
      issuer: config.origin,
      store,
      configuration: config.cloudTokens
    })
    const app = createAuthApp({ ...config, store, provider, tokens })
    server = serve({ fetch: app.fetch, port: config.port, hostname: config.hostname })
  } catch (error) {
    store.close()
    throw error
  }
  server.requestTimeout = 30_000
  server.headersTimeout = 10_000
  let stopping
  function stop() {
    if (stopping) {
      return stopping
    }
    stopping = new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        server.closeAllConnections()
        reject(new Error('Tavro auth shutdown exceeded 10 seconds'))
      }, SHUTDOWN_TIMEOUT_MS)
      deadline.unref()
      server.close((error) => {
        clearTimeout(deadline)
        store.close()
        if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') {
          reject(error)
        } else {
          resolve()
        }
      })
    })
    return stopping
  }
  return { server, stop }
}
