import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { html } from 'hono/html'
import { AuthStoreError } from './session-store.mjs'
import { syncAccount } from './authkit.mjs'
import { organizationAction } from './workos-organizations.mjs'
import { page } from './approval-page.mjs'
import {
  DESKTOP_CLIENT,
  SERVER_CLIENT,
  HOST_CODE,
  requireInput,
  validateBinding,
  routeBrowserSignIn
} from './browser-sign-in.mjs'

const AUTH = '/v1/desktop/auth'
const REQUEST = '/v1/server-sign-in/requests'
const CONSOLE_TTL = 60_000

function bearer(context) {
  const token = /^Bearer ([^\s,]{1,4096})$/i.exec(context.req.header('Authorization') ?? '')?.[1]
  if (!token) {
    throw new AuthStoreError(401, 'invalid_access_token')
  }
  return token
}

async function jsonBody(context) {
  requireInput(context.req.header('Content-Type')?.split(';')[0].trim() === 'application/json')
  let body
  try {
    body = await context.req.json()
  } catch {
    throw new AuthStoreError(400, 'invalid_json')
  }
  requireInput(body !== null && typeof body === 'object' && !Array.isArray(body))
  return body
}

function requireIntegration(config, context) {
  if (!config) {
    throw new AuthStoreError(404, 'service_unavailable')
  }
  const hash = (value) => createHash('sha256').update(value).digest()
  if (!timingSafeEqual(hash(bearer(context)), hash(config.secret))) {
    throw new AuthStoreError(403, 'invalid_service_credentials')
  }
}

export function createAuthApp({
  origin,
  store,
  provider,
  tokens,
  consoleService,
  sharing,
  now = Date.now
}) {
  const app = new Hono()
  const answer = (result) => ({
    ...result,
    capabilities: {
      flags: {
        ...tokens.flags,
        'team.member': result.organizations.length > 0,
        billing: Boolean(consoleService),
        'artifacts.share': Boolean(sharing),
        'share.create': Boolean(sharing)
      },
      refreshedAt: now(),
      ...(consoleService && { consoleOrigin: consoleService.origin })
    }
  })
  async function refreshAccount(accessToken) {
    const { cloud } = store.authenticate(accessToken)
    await syncAccount(store, provider.users, cloud.userId)
    return store.authenticate(accessToken)
  }
  app.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store')
    context.header('Referrer-Policy', 'no-referrer')
    context.header('X-Content-Type-Options', 'nosniff')
    context.header(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    await next()
  })
  app.use(
    '*',
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (context) => context.json({ error: 'request_too_large' }, 413)
    })
  )
  app.onError((error, context) => {
    const known = error instanceof AuthStoreError
    const status = known ? error.status : 502
    const code = known ? error.code : 'identity_service_unavailable'
    // Provider errors can carry credentials, API bodies and complete callback URLs.
    if (!known) {
      console.error(
        '[tavro-auth] request failed',
        context.req.routePath,
        Number(error.status) || 502
      )
    }
    if (
      context.req.method === 'GET' &&
      ['/auth/callback', '/sign-in', '/approve', HOST_CODE, `${AUTH}/authorize`].includes(
        context.req.path
      )
    ) {
      return context.html(
        page(
          'Sign-in could not finish',
          html`<p>Return to Tavro and start a new sign-in.</p>
            <p class="muted">${code}</p>`
        ),
        status
      )
    }
    return context.json(
      { error: code, ...(code === 'host_proof_stale' && { serverTime: error.serverTime }) },
      status
    )
  })
  routeBrowserSignIn(app, { origin, provider, store, now })
  app.get('/healthz', (c) => c.json({ status: 'ok' }))
  app.get('/readyz', (c) => {
    try {
      store.checkReadiness()
      return c.json({ status: 'ready' })
    } catch {
      return c.json({ status: 'unavailable' }, 503)
    }
  })
  app.get('/.well-known/jwks.json', (c) => c.json(tokens.jwks()))
  app.get(`${AUTH}/clients/:client`, (c) => {
    const clientId = c.req.param('client')
    if (![SERVER_CLIENT, DESKTOP_CLIENT].includes(clientId)) {
      throw new AuthStoreError(404, 'unknown_client')
    }
    return c.json({ clientId })
  })
  app.post(REQUEST, async (c) => {
    const body = await jsonBody(c)
    validateBinding(body, SERVER_CLIENT)
    return c.json(store.createServerRequest(body, `${origin}/approve`, origin + HOST_CODE), 201)
  })
  app.post(`${REQUEST}/poll`, async (c) => c.json(store.pollServerRequest(await jsonBody(c))))
  app.post(`${REQUEST}/close`, async (c) => {
    store.closeServerRequest(await jsonBody(c))
    return c.json({})
  })
  app.post(`${AUTH}/session`, async (c) => c.json(answer(store.exchangeCode(await jsonBody(c)))))
  app.post(`${AUTH}/refresh`, async (c) => {
    const { refreshToken } = await jsonBody(c)
    const userId = store.refreshSubject(refreshToken)
    try {
      await syncAccount(store, provider.users, userId)
    } catch (error) {
      if (
        error instanceof AuthStoreError &&
        ['account_unavailable', 'verified_email_required'].includes(error.code)
      ) {
        throw new AuthStoreError(401, 'invalid_refresh_token')
      }
      throw error
    }
    return c.json(answer(store.refresh(refreshToken)))
  })
  app.post(`${AUTH}/capabilities`, async (c) => c.json(answer(await refreshAccount(bearer(c)))))
  app.post(`${AUTH}/profile`, async (c) => {
    const token = bearer(c),
      body = await jsonBody(c)
    await refreshAccount(token)
    return c.json(answer(store.createProfile(token, body.refreshToken, body)))
  })
  app.post(`${AUTH}/org`, async (c) => {
    const token = bearer(c),
      { orgId } = await jsonBody(c)
    await refreshAccount(token)
    return c.json(answer(store.selectOrg(token, orgId)))
  })
  app.post(`${AUTH}/logout`, async (c) => {
    store.logout(bearer(c), (await jsonBody(c)).refreshToken)
    return c.json({})
  })
  for (const [path, flag, mint] of [
    ['relay-token', 'relay.use', tokens.mintRelay],
    ['connector-token', 'connector.hostKey', tokens.mintConnector]
  ]) {
    app.post(`${AUTH}/${path}`, async (c) => {
      const accessToken = bearer(c)
      const body = await jsonBody(c)
      if (tokens.flags[flag]) {
        await refreshAccount(accessToken)
      }
      return c.json(await mint(accessToken, body))
    })
  }
  for (const action of ['members', 'invites', 'invites/revoke', 'members/role', 'members/remove']) {
    app.on(
      action === 'members' ? 'GET' : 'POST',
      `/v1/desktop/orgs/:orgId/${action}`,
      async (c) => {
        const { cloud } = await refreshAccount(bearer(c))
        const input = action === 'members' ? {} : await jsonBody(c)
        return c.json(
          await organizationAction(
            provider.users,
            cloud.userId,
            c.req.param('orgId'),
            action,
            input
          )
        )
      }
    )
  }
  app.get('/console', (c) => {
    if (!consoleService) {
      throw new AuthStoreError(404, 'service_unavailable')
    }
    return c.redirect(`${consoleService.origin}/console`)
  })
  app.post('/v1/desktop/console/ticket', async (c) => {
    if (!consoleService) {
      throw new AuthStoreError(404, 'service_unavailable')
    }
    const accessToken = bearer(c),
      input = await jsonBody(c)
    requireInput(input.page == null || input.page === 'home')
    const current = await refreshAccount(accessToken)
    if (input.orgId && current.cloud.activeOrgId !== input.orgId) {
      throw new AuthStoreError(403, 'not_a_member')
    }
    const ticket = store.putBrowserGrant(
      'console',
      { sessionId: store.consoleSession(accessToken), orgId: input.orgId },
      CONSOLE_TTL
    )
    const url = new URL('/console/ticket', consoleService.origin)
    url.searchParams.set('t', ticket)
    return c.json({ url: url.href, expiresAt: now() + CONSOLE_TTL })
  })
  app.post('/v1/console/ticket/exchange', async (c) => {
    requireIntegration(consoleService, c)
    const grant = store.takeBrowserGrant('console', (await jsonBody(c)).ticket)
    const identity = store.readConsoleSession(grant.sessionId)
    await syncAccount(store, provider.users, identity.cloud.userId)
    const current = store.readConsoleSession(grant.sessionId)
    if (grant.orgId && current.cloud.activeOrgId !== grant.orgId) {
      throw new AuthStoreError(403, 'not_a_member')
    }
    return c.json(current)
  })
  app.post('/v1/sharing/introspect', async (c) => {
    requireIntegration(sharing, c)
    return c.json(await refreshAccount((await jsonBody(c)).accessToken))
  })
  app.notFound((c) => c.json({ error: 'not_found' }, 404))
  return app
}
