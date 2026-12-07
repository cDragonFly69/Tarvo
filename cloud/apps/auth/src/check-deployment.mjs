import { accessSync, constants, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { deployment } from './deployment.mjs'

const config = deployment(process.env)
if (config.filename !== ':memory:') {
  accessSync(dirname(config.filename), constants.R_OK | constants.W_OK | constants.X_OK)
  if (existsSync(config.filename)) {
    accessSync(config.filename, constants.R_OK | constants.W_OK)
  }
}
console.info(
  JSON.stringify(
    {
      configuration: 'valid',
      origin: config.origin,
      hostname: config.hostname,
      port: config.port,
      persistentStorage: config.filename !== ':memory:',
      relayEnabled: config.cloudTokens.relay,
      connectorEnabled: config.cloudTokens.connector,
      wakeEnabled: config.cloudTokens.wake
    },
    null,
    2
  )
)
