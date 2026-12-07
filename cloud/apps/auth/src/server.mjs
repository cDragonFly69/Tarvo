import { deployment } from './deployment.mjs'
import { startAuthService } from './service.mjs'

const config = deployment(process.env)
const { server, stop } = startAuthService(config)
server.once('listening', () => console.info('[tavro-auth] listening on port', config.port))
server.once('error', () => {
  console.error('[tavro-auth] HTTP listener failed')
  process.exit(1)
})
function shutdown() {
  stop().catch(() => {
    console.error('[tavro-auth] shutdown failed')
    process.exit(1)
  })
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
