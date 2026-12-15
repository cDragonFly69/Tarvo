// Manages a local CLIProxyAPI gateway so Claude Code and Codex can call models carried by Antigravity OAuth accounts.

import { spawnProcess } from '@tavro/process-host'
import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { get as httpGet } from 'node:http'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { antigravityGatewayAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import type { CcSwitchRoute, CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { getAntigravityAccountService } from '../antigravity/native-account-host'
import { captureProxyEndpoint, protectedProxyEndpoint } from '../network/managed/network-desktop'
import {
  antigravityGatewayIdentity,
  buildCliProxyGatewayConfigYaml,
  findCliProxyApiBinary,
  syncAntigravityAuthFiles,
  withLoopbackNoProxy
} from './cc-switch-cliproxy-auth-sync'

export { withLoopbackNoProxy }

const HEALTH_TIMEOUT_MS = 10_000
const HEALTH_POLL_MS = 150
const MAX_STDERR_BYTES = 4096

type RunningGateway = {
  port: number
  apiKey: string
  authDir: string
  child: ReturnType<typeof spawnProcess>
}

function allocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = address && typeof address !== 'string' ? address.port : 0
      server.close((error) => {
        if (error || port <= 0) {
          reject(error ?? new Error('Could not allocate a loopback port for CLIProxyAPI.'))
        } else {
          resolve(port)
        }
      })
    })
  })
}

function checkGatewayHealth(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const req = httpGet(`http://127.0.0.1:${port}/healthz`, { timeout: 1000 }, (res) => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

function resolveUpstreamProxyUrl(): string | undefined {
  const capture = captureProxyEndpoint('agy')
  if (capture) {
    return capture
  }
  const managed = protectedProxyEndpoint('executor')
  if (managed) {
    return managed
  }
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy
  return envProxy?.trim() || undefined
}

let runningGateway: Promise<RunningGateway> | undefined
let quitRegistered = false

async function startGateway(): Promise<RunningGateway> {
  const binary = await findCliProxyApiBinary()
  if (!binary) {
    throw new Error(
      'CLIProxyAPI binary was not found. Build ~/codeproject/CLIProxyAPI/cli-proxy-api or set TAVRO_CLIPROXY_API_BIN.'
    )
  }
  const rootDir = join(getAppEnvironment().getPath('userData'), 'cliproxy-gateway')
  const authDir = join(rootDir, 'auths')
  const configPath = join(rootDir, 'config.yaml')
  await mkdir(authDir, { recursive: true, mode: 0o700 })
  const port = await allocateLoopbackPort()
  const apiKey = randomBytes(32).toString('hex')
  const yaml = buildCliProxyGatewayConfigYaml({
    port,
    authDir,
    apiKey,
    proxyUrl: resolveUpstreamProxyUrl()
  })
  await writeFile(configPath, yaml, { mode: 0o600 })
  const child = spawnProcess({
    program: binary,
    args: ['-config', configPath],
    cwd: rootDir,
    stdio: ['ignore', 'ignore', 'pipe']
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-MAX_STDERR_BYTES)
  })
  const exitState: { reason: string | null } = { reason: null }
  child.once('exit', (code, signal) => {
    exitState.reason = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`
    runningGateway = undefined
  })
  child.once('error', (error) => {
    exitState.reason = error.message
    runningGateway = undefined
  })
  const deadline = Date.now() + HEALTH_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (exitState.reason !== null) {
      throw new Error(`CLIProxyAPI failed to start (${exitState.reason}): ${stderr.trim()}`.trim())
    }
    if (await checkGatewayHealth(port)) {
      if (!quitRegistered) {
        quitRegistered = true
        getAppEnvironment().onWillQuit(() => {
          void runningGateway?.then((gw) => {
            if (!gw.child.killed) {
              gw.child.kill('SIGTERM')
            }
          })
        })
      }
      return { port, apiKey, authDir, child }
    }
    await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_MS))
  }
  child.kill('SIGTERM')
  throw new Error(`CLIProxyAPI did not become healthy within ${HEALTH_TIMEOUT_MS}ms.`)
}

async function ensureRunningGateway(): Promise<RunningGateway> {
  if (!runningGateway) {
    runningGateway = startGateway().catch((error) => {
      runningGateway = undefined
      throw error
    })
  }
  return runningGateway
}

export async function resolveAntigravityGatewaySelection(
  route: CcSwitchRoute
): Promise<{ name: string; binding: CcSwitchRouteBinding }> {
  const accountId = antigravityGatewayAccountId(route.providerId)
  if (!accountId || (route.app !== 'claude' && route.app !== 'codex')) {
    throw new Error('Antigravity gateway routing is only available for Claude and Codex chats.')
  }
  const service = await getAntigravityAccountService({ runtime: 'host' })
  const state = await service.listAccounts()
  const matched =
    accountId === 'current'
      ? state.currentAccount
      : state.accounts.find((entry) => entry.id === accountId)
  if (!matched) {
    throw new Error('The selected Antigravity subscription account was not found.')
  }
  const name = matched.email?.trim() || matched.subject?.trim() || 'Antigravity'
  return {
    name,
    binding: {
      route: { ...route },
      endpointIdentity: antigravityGatewayIdentity(route.app, accountId)
    }
  }
}

export async function ensureAntigravityGatewayEndpoint(binding: CcSwitchRouteBinding): Promise<{
  baseURL: string
  apiKey: string
  routedModel: string
}> {
  const accountId = antigravityGatewayAccountId(binding.route.providerId)
  if (!accountId || (binding.route.app !== 'claude' && binding.route.app !== 'codex')) {
    throw new Error('Invalid Antigravity gateway route binding.')
  }
  if (binding.endpointIdentity !== antigravityGatewayIdentity(binding.route.app, accountId)) {
    throw new Error('The selected Antigravity account route changed. Select the account again.')
  }
  const service = await getAntigravityAccountService({ runtime: 'host' })
  const credentials = await service.readGatewayOAuthCredentials()
  const rootDir = join(getAppEnvironment().getPath('userData'), 'cliproxy-gateway')
  const authDir = join(rootDir, 'auths')
  const prefixes = await syncAntigravityAuthFiles(authDir, credentials)
  const prefix = prefixes.get(accountId)
  if (!prefix) {
    throw new Error(
      'The selected Antigravity account has no active OAuth credential. Sign in again in Accounts.'
    )
  }
  const gateway = await ensureRunningGateway()
  return {
    baseURL:
      binding.route.app === 'codex'
        ? `http://127.0.0.1:${gateway.port}/v1`
        : `http://127.0.0.1:${gateway.port}`,
    apiKey: gateway.apiKey,
    routedModel: `${prefix}/${binding.route.model}`
  }
}
