const hostname = process.env.AUTH_BIND_HOST || '127.0.0.1'
const host = hostname === '0.0.0.0' ? '127.0.0.1' : hostname === '::' ? '::1' : hostname
const address = new URL(
  `http://${host.includes(':') ? `[${host}]` : host}:${process.env.PORT || 8080}/readyz`
)
try {
  const response = await fetch(address, { signal: AbortSignal.timeout(4000), redirect: 'error' })
  if (!response.ok || (await response.json()).status !== 'ready') {
    throw new Error('not ready')
  }
} catch {
  console.error('[tavro-auth] readiness check failed')
  process.exitCode = 1
}
