import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { sessionKeyBytes } from './session-key.mjs'

const MINUTE = 60_000
const ACCESS_TTL = 15 * MINUTE
const SESSION_TTL = 30 * 24 * 60 * MINUTE
const CODE_TTL = 5 * MINUTE
const APPROVAL_TTL = 10 * MINUTE
const BROWSER_GRANT_TTL = 10 * MINUTE
const REPLAY_GRACE = MINUTE
const POLL_INTERVAL = 5000
const RECENT_LOGIN = 5 * MINUTE
const CONNECTOR_MACHINE_LIMIT = 128
export const CONNECTOR_PROOF_SKEW = 5 * MINUTE
const MIGRATION = new URL('../migrations/0001_auth.sql', import.meta.url)
const SQL_PROFILE = `
 SELECT p.id AS cloudProfileId, u.id AS userId, u.email, u.display_name AS displayName,
        u.avatar_url AS avatarUrl, m.org_id AS activeOrgId, m.name AS activeOrgName, p.linked_at AS linkedAt
 FROM profiles p JOIN auth_users u ON u.id=p.user_id
 LEFT JOIN memberships m ON m.org_id=p.org_id AND m.user_id=u.id WHERE p.id=?`
const opaque = () => randomBytes(32).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest('base64url')
const PKCE = /^[A-Za-z0-9._~-]{43,128}$/
const DIGEST = /^[A-Za-z0-9_-]{43}$/
const SHORT = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/
const SHORT_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const compact = (row) =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null))

export class AuthStoreError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

export function requireThat(condition, status = 400, code = 'invalid_request') {
  if (!condition) {
    throw new AuthStoreError(status, code)
  }
}

function text(value, maximum = 256) {
  requireThat(
    typeof value === 'string' &&
      value.length > 0 &&
      value.length <= maximum &&
      !/\p{Cc}/u.test(value)
  )
  return value
}

function maybeText(value, maximum) {
  return value == null ? null : text(value, maximum)
}

function secretDigest(token, code, status = 401) {
  requireThat(typeof token === 'string' && DIGEST.test(token), status, code)
  return digest(token)
}

function href(value) {
  const raw = text(value, 2048)
  requireThat(URL.canParse(raw))
  const url = new URL(raw)
  requireThat(url.protocol === 'https:' && !url.username && !url.password)
  return url.href
}

function binding(input) {
  requireThat(input.codeChallengeMethod === 'S256' && DIGEST.test(text(input.codeChallenge)))
  return {
    clientId: text(input.clientId),
    codeChallengeMethod: 'S256',
    codeChallenge: input.codeChallenge,
    redirectUri: text(input.redirectUri, 2048),
    localProfileId: text(input.localProfileId),
    state: text(input.state, 512),
    nonce: text(input.nonce, 512)
  }
}

function approvalDisplay(input) {
  const list = (items, max) => {
    requireThat(Array.isArray(items) && items.length <= max)
    return items.map((item) => text(item))
  }
  requireThat(['macos', 'linux', 'windows'].includes(input.machinePlatform))
  return {
    machineLabel: text(input.machineLabel),
    machinePlatform: input.machinePlatform,
    ...(input.previousUserId != null && { previousUserId: text(input.previousUserId) }),
    ...(input.previousEmail != null && { previousEmail: text(input.previousEmail, 320) }),
    ...(input.linkOwnerUserIds != null && { linkOwnerUserIds: list(input.linkOwnerUserIds, 8) }),
    ...(input.linkedBotNames != null && { linkedBotNames: list(input.linkedBotNames, 5) })
  }
}

export class SessionStore {
  #db
  #key
  #now

  constructor({ filename, sessionKey, now = Date.now }) {
    this.#key = sessionKeyBytes(sessionKey)
    this.#now = now
    this.#db = new DatabaseSync(filename, {
      enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false
    })
    try {
      this.#db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000')
      this.#transaction(() => {
        const { user_version: version } = this.#db.prepare('PRAGMA user_version').get()
        if (version === 0) {
          this.#db.exec(readFileSync(MIGRATION, 'utf8'))
          this.#db.exec('PRAGMA user_version=1')
        } else if (version !== 1) {
          throw new Error('Unsupported Tavro auth database version')
        }
      })
    } catch (error) {
      this.#db.close()
      throw error
    }
  }

  close() {
    this.#db.close()
  }

  checkReadiness() {
    this.#db.prepare('SELECT id FROM auth_users LIMIT 1').get()
  }

  #transaction(operation) {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }

  #derive(label, input) {
    return createHmac('sha256', this.#key)
      .update(label)
      .update('\0')
      .update(input)
      .digest('base64url')
  }

  #prune(now) {
    this.#db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now)
    this.#db.prepare('DELETE FROM auth_codes WHERE expires_at<=?').run(now)
    this.#db.prepare('DELETE FROM server_requests WHERE expires_at<=?').run(now)
  }

  // Provider verifiers remain in the HttpOnly browser cookie; only the one-use ticket digest is stored.
  putBrowserGrant(kind, value, ttlMs = BROWSER_GRANT_TTL) {
    const now = this.#now()
    requireThat(Number.isSafeInteger(ttlMs) && ttlMs > 0 && Number.isSafeInteger(now + ttlMs))
    const encoded = JSON.stringify(value)
    requireThat(typeof encoded === 'string')
    return this.#transaction(() => {
      this.#db.prepare('DELETE FROM browser_grants WHERE expires_at<=?').run(now)
      const token = opaque()
      this.#db
        .prepare('INSERT INTO browser_grants(digest,kind,value,expires_at) VALUES(?,?,?,?)')
        .run(digest(token), text(kind), encoded, now + ttlMs)
      return token
    })
  }

  takeBrowserGrant(kind, token) {
    const row = this.#db
      .prepare(
        'DELETE FROM browser_grants WHERE digest=? AND kind=? AND expires_at>? RETURNING value'
      )
      .get(secretDigest(token, 'invalid_browser_grant', 400), text(kind), this.#now())
    requireThat(row, 400, 'invalid_browser_grant')
    return JSON.parse(row.value)
  }

  // Only the verified identity provider supplies this complete, user-scoped active membership list.
  syncIdentity(user, organizations) {
    const id = text(user.id)
    const email = text(user.email, 320)
    const displayName = maybeText(user.displayName, 512)
    const avatar = user.avatarUrl == null ? null : href(user.avatarUrl)
    requireThat(Array.isArray(organizations))
    this.#transaction(() => {
      this.#db
        .prepare(`INSERT INTO auth_users VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        email=excluded.email,display_name=excluded.display_name,avatar_url=excluded.avatar_url`)
        .run(id, email, displayName, avatar)
      this.#db.prepare('DELETE FROM memberships WHERE user_id=?').run(id)
      const insert = this.#db.prepare('INSERT INTO memberships VALUES(?,?,?,?)')
      for (const org of organizations) {
        insert.run(id, text(org.orgId), text(org.name, 512), maybeText(org.role, 128))
      }
      this.#db
        .prepare(`UPDATE profiles SET org_id=NULL WHERE user_id=? AND org_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=profiles.user_id AND m.org_id=profiles.org_id)`)
        .run(id)
    })
  }

  #summary(profileId) {
    const cloud = compact(this.#db.prepare(SQL_PROFILE).get(profileId))
    const organizations = this.#db
      .prepare('SELECT org_id AS orgId,name,role FROM memberships WHERE user_id=? ORDER BY org_id')
      .all(cloud.userId)
      .map(compact)
    return { cloud, organizations }
  }

  #assertUser(userId) {
    requireThat(
      this.#db.prepare('SELECT 1 FROM auth_users WHERE id=?').get(text(userId)),
      401,
      'unknown_account'
    )
  }

  #putCode(userId, auth, now, authenticatedAt) {
    requireThat(
      Number.isSafeInteger(authenticatedAt) && authenticatedAt > 0 && authenticatedAt <= now
    )
    const code = opaque()
    this.#db
      .prepare('INSERT INTO auth_codes VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(
        digest(code),
        userId,
        auth.clientId,
        auth.codeChallenge,
        auth.state,
        auth.nonce,
        auth.redirectUri,
        auth.localProfileId,
        authenticatedAt,
        now + CODE_TTL
      )
    return code
  }

  issueCode(userId, authorization, authenticatedAt = this.#now()) {
    const auth = binding(authorization)
    return this.#transaction(() => {
      this.#assertUser(userId)
      const now = this.#now()
      this.#prune(now)
      return this.#putCode(userId, auth, now, authenticatedAt)
    })
  }

  #startSession(profileId, now, authenticatedAt) {
    const sessionUntil = authenticatedAt + SESSION_TTL
    requireThat(sessionUntil > now, 401, 'invalid_grant')
    const accessToken = opaque(),
      refreshToken = opaque(),
      expiresAt = Math.min(now + ACCESS_TTL, sessionUntil)
    this.#db
      .prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?)')
      .run(
        randomUUID(),
        profileId,
        digest(refreshToken),
        digest(accessToken),
        expiresAt,
        sessionUntil,
        authenticatedAt
      )
    return { accessToken, refreshToken, expiresAt, ...this.#summary(profileId) }
  }

  exchangeCode({ code, codeVerifier, state, nonce, redirectUri, localProfileId }) {
    const key = digest(text(code))
    requireThat(typeof codeVerifier === 'string' && PKCE.test(codeVerifier), 401, 'invalid_grant')
    return this.#transaction(() => {
      const row = this.#db.prepare('SELECT * FROM auth_codes WHERE digest=?').get(key)
      const now = this.#now()
      requireThat(
        row &&
          row.expires_at > now &&
          row.state === state &&
          row.nonce === nonce &&
          row.redirect_uri === redirectUri &&
          row.local_id === localProfileId &&
          timingSafeEqual(Buffer.from(row.challenge), Buffer.from(digest(codeVerifier))),
        401,
        'invalid_grant'
      )
      this.#db.prepare('DELETE FROM auth_codes WHERE digest=?').run(key)
      this.#db
        .prepare(
          'INSERT INTO profiles(id,user_id,local_id,linked_at) VALUES(?,?,?,?) ON CONFLICT(user_id,local_id) DO NOTHING'
        )
        .run(randomUUID(), row.user_id, localProfileId, now)
      const { id } = this.#db
        .prepare('SELECT id FROM profiles WHERE user_id=? AND local_id=?')
        .get(row.user_id, localProfileId)
      return this.#startSession(id, now, row.authenticated_at)
    })
  }

  #active(token, now = this.#now()) {
    const row = this.#db
      .prepare('SELECT * FROM sessions WHERE access_hash=? AND access_until>? AND expires_at>?')
      .get(secretDigest(token, 'invalid_access_token'), now, now)
    requireThat(row, 401, 'invalid_access_token')
    return row
  }

  authenticate(accessToken) {
    return this.#summary(this.#active(accessToken).profile_id)
  }

  consoleSession(accessToken) {
    return this.#active(accessToken).id
  }

  readConsoleSession(id) {
    const row = this.#db
      .prepare('SELECT profile_id FROM sessions WHERE id=? AND expires_at>?')
      .get(text(id), this.#now())
    requireThat(row, 401, 'invalid_session')
    return this.#summary(row.profile_id)
  }

  revokeUserSessions(userId) {
    const id = text(userId)
    this.#transaction(() => {
      this.#db
        .prepare(
          'DELETE FROM sessions WHERE profile_id IN (SELECT id FROM profiles WHERE user_id=?)'
        )
        .run(id)
      this.#db.prepare('DELETE FROM auth_codes WHERE user_id=?').run(id)
      this.#db
        .prepare(
          "DELETE FROM browser_grants WHERE kind='approval' AND json_extract(value,'$.userId')=?"
        )
        .run(id)
      this.#db
        .prepare("UPDATE server_requests SET status='closed' WHERE user_id=? AND status='approved'")
        .run(id)
    })
  }

  #refreshSession(key, now) {
    return this.#db
      .prepare(`WITH matches(family_id,used_at) AS (
      SELECT id,NULL FROM sessions WHERE refresh_hash=?
      UNION ALL SELECT family_id,used_at FROM spent_refresh WHERE digest=?
    )
    SELECT s.*,p.user_id,m.used_at FROM matches m JOIN sessions s ON s.id=m.family_id
    JOIN profiles p ON p.id=s.profile_id WHERE s.expires_at>?`)
      .get(key, key, now)
  }

  refreshSubject(refreshToken) {
    const row = this.#refreshSession(
      secretDigest(refreshToken, 'invalid_refresh_token'),
      this.#now()
    )
    requireThat(row, 401, 'invalid_refresh_token')
    return row.user_id
  }

  refresh(refreshToken) {
    const key = secretDigest(refreshToken, 'invalid_refresh_token')
    const result = this.#transaction(() => {
      const now = this.#now()
      const row = this.#refreshSession(key, now)
      if (!row) {
        return null
      }
      if (row.used_at !== null && now - row.used_at >= REPLAY_GRACE) {
        this.#db.prepare('DELETE FROM sessions WHERE id=?').run(row.id)
        return null // Commit the revocation before answering the rejected refresh.
      }
      const access = this.#derive('rotate-access-v1', refreshToken)
      const next = this.#derive('rotate-refresh-v1', refreshToken)
      if (row.used_at !== null) {
        if (row.refresh_hash !== digest(next)) {
          return null
        }
        return {
          accessToken: access,
          refreshToken: next,
          expiresAt: row.access_until,
          ...this.#summary(row.profile_id)
        }
      }
      const expiresAt = Math.min(now + ACCESS_TTL, row.expires_at)
      this.#db
        .prepare('INSERT INTO spent_refresh VALUES(?,?,?,?)')
        .run(key, row.id, row.access_hash, now)
      this.#db
        .prepare('UPDATE sessions SET access_hash=?,refresh_hash=?,access_until=? WHERE id=?')
        .run(digest(access), digest(next), expiresAt, row.id)
      return {
        accessToken: access,
        refreshToken: next,
        expiresAt,
        ...this.#summary(row.profile_id)
      }
    })
    requireThat(result, 401, 'invalid_refresh_token')
    return result
  }

  #provePair(accessToken, refreshToken) {
    const session = this.#active(accessToken)
    requireThat(
      timingSafeEqual(
        Buffer.from(session.refresh_hash),
        Buffer.from(secretDigest(refreshToken, 'invalid_refresh_token'))
      ),
      401,
      'invalid_refresh_token'
    )
    return session
  }

  #member(userId, orgId) {
    requireThat(
      this.#db
        .prepare('SELECT 1 FROM memberships WHERE user_id=? AND org_id=?')
        .get(userId, text(orgId)),
      403,
      'not_a_member'
    )
  }

  createProfile(accessToken, refreshToken, { orgId, name } = {}) {
    return this.#transaction(() => {
      const session = this.#provePair(accessToken, refreshToken)
      const { user_id } = this.#db
        .prepare('SELECT user_id FROM profiles WHERE id=?')
        .get(session.profile_id)
      if (orgId != null) {
        this.#member(user_id, orgId)
      }
      const id = randomUUID(),
        now = this.#now()
      this.#db
        .prepare('INSERT INTO profiles(id,user_id,name,org_id,linked_at) VALUES(?,?,?,?,?)')
        .run(id, user_id, maybeText(name, 512), orgId ?? null, now)
      return this.#startSession(id, now, session.authenticated_at)
    })
  }

  selectOrg(accessToken, orgId) {
    return this.#transaction(() => {
      const { profile_id } = this.#active(accessToken)
      const { user_id } = this.#db
        .prepare('SELECT user_id FROM profiles WHERE id=?')
        .get(profile_id)
      this.#member(user_id, orgId)
      this.#db.prepare('UPDATE profiles SET org_id=? WHERE id=?').run(orgId, profile_id)
      return this.#summary(profile_id)
    })
  }

  logout(accessToken, refreshToken) {
    this.#transaction(() => {
      // Sign-out can race a successful refresh or start after access expiry.
      const access = secretDigest(accessToken, 'invalid_access_token'),
        refresh = secretDigest(refreshToken, 'invalid_refresh_token')
      const row = this.#db
        .prepare(`SELECT id FROM sessions WHERE access_hash=? AND refresh_hash=?
        UNION ALL SELECT family_id AS id FROM spent_refresh WHERE previous_access_hash=? AND digest=?`)
        .get(access, refresh, access, refresh)
      requireThat(row, 401, 'invalid_refresh_token')
      this.#db.prepare('DELETE FROM sessions WHERE id=?').run(row.id)
    })
  }

  acceptConnectorProof(accessToken, { userId, machineId, publicKey, nonce, signedAt, reset }) {
    this.#transaction(() => {
      const now = this.#now()
      const session = this.#active(accessToken, now)
      requireThat(
        this.#summary(session.profile_id).cloud.userId === userId,
        403,
        'host_proof_invalid'
      )
      if (Math.abs(now - signedAt) > CONNECTOR_PROOF_SKEW) {
        const error = new AuthStoreError(403, 'host_proof_stale')
        error.serverTime = now
        throw error
      }
      this.#db.prepare('DELETE FROM connector_proof_nonces WHERE expires_at<?').run(now)
      const fresh = this.#db
        .prepare('INSERT INTO connector_proof_nonces VALUES(?,?,?,?) ON CONFLICT DO NOTHING')
        .run(userId, machineId, nonce, signedAt + CONNECTOR_PROOF_SKEW)
      requireThat(fresh.changes === 1, 403, 'host_proof_replayed')
      const previous = this.#db
        .prepare('SELECT public_key FROM connector_keys WHERE user_id=? AND machine_id=?')
        .get(userId, machineId)
      if (!previous) {
        const { size } = this.#db
          .prepare('SELECT count(*) AS size FROM connector_keys WHERE user_id=?')
          .get(userId)
        requireThat(size < CONNECTOR_MACHINE_LIMIT, 403, 'host_key_limit')
        this.#db
          .prepare('INSERT INTO connector_keys VALUES(?,?,?)')
          .run(userId, machineId, publicKey)
      } else if (previous.public_key !== publicKey) {
        requireThat(reset === true, 403, 'host_key_mismatch')
        requireThat(
          now >= session.authenticated_at && now - session.authenticated_at <= RECENT_LOGIN,
          403,
          'recent_sign_in_required'
        )
        this.#db
          .prepare('UPDATE connector_keys SET public_key=? WHERE user_id=? AND machine_id=?')
          .run(publicKey, userId, machineId)
      }
    })
  }

  createServerRequest(body, verificationBaseUrl, redirectUri) {
    const auth = binding({ ...body, redirectUri })
    const display = approvalDisplay(body)
    const verification = new URL(verificationBaseUrl)
    const now = this.#now(),
      requestId = randomUUID(),
      claimToken = opaque()
    return this.#transaction(() => {
      this.#prune(now)
      for (let attempt = 0; attempt < 4; attempt++) {
        const chars = [...randomBytes(8)].map((byte) => SHORT_ALPHABET[byte & 31]).join('')
        const userCode = `${chars.slice(0, 4)}-${chars.slice(4)}`
        const result = this.#db
          .prepare(`INSERT INTO server_requests VALUES(?,?,?,'pending',NULL,NULL,?,?,?,?,?)
          ON CONFLICT(user_code_hash) DO NOTHING`)
          .run(
            requestId,
            digest(claimToken),
            this.#derive('user-code-v1', userCode),
            JSON.stringify(auth),
            JSON.stringify(display),
            now,
            POLL_INTERVAL,
            now + APPROVAL_TTL
          )
        if (!result.changes) {
          continue
        }
        verification.searchParams.set('user_code', userCode)
        return {
          requestId,
          claimToken,
          userCode,
          verificationUrl: verification.href,
          intervalSeconds: POLL_INTERVAL / 1000,
          expiresInSeconds: APPROVAL_TTL / 1000
        }
      }
      throw new AuthStoreError(503, 'sign_in_busy')
    })
  }

  getServerRequest(userCode) {
    requireThat(typeof userCode === 'string' && SHORT.test(userCode), 404, 'unknown_request')
    const row = this.#db
      .prepare(
        "SELECT id,display FROM server_requests WHERE user_code_hash=? AND status='pending' AND expires_at>?"
      )
      .get(this.#derive('user-code-v1', userCode), this.#now())
    requireThat(row, 404, 'unknown_request')
    return { requestId: row.id, userCode, ...JSON.parse(row.display) }
  }

  decideServerRequest({ requestId, userCode, userId, approved }, authenticatedAt = this.#now()) {
    requireThat(typeof approved === 'boolean')
    this.#transaction(() => {
      const req = this.getServerRequest(userCode)
      requireThat(req.requestId === requestId, 404, 'unknown_request')
      this.#assertUser(userId)
      requireThat(
        Number.isSafeInteger(authenticatedAt) &&
          authenticatedAt > 0 &&
          authenticatedAt <= this.#now()
      )
      this.#db
        .prepare('UPDATE server_requests SET status=?,user_id=?,authenticated_at=? WHERE id=?')
        .run(approved ? 'approved' : 'denied', userId, authenticatedAt, requestId)
    })
  }

  #claimed({ requestId, claimToken }) {
    const row = this.#db
      .prepare('SELECT * FROM server_requests WHERE id=? AND claim_hash=?')
      .get(text(requestId), digest(text(claimToken)))
    requireThat(row, 404, 'unknown_request')
    return row
  }

  pollServerRequest(claim) {
    return this.#transaction(() => {
      const row = this.#claimed(claim),
        now = this.#now()
      if (row.expires_at <= now || row.status === 'closed' || row.status === 'claimed') {
        return { status: 'expired' }
      }
      if (row.status === 'denied') {
        return { status: 'denied' }
      }
      if (row.status === 'approved') {
        const auth = JSON.parse(row.binding)
        const code = this.#putCode(row.user_id, auth, now, row.authenticated_at)
        this.#db.prepare("UPDATE server_requests SET status='claimed' WHERE id=?").run(row.id)
        return { status: 'approved', code, redirectUri: auth.redirectUri }
      }
      const early = row.next_poll > now
      const interval = early ? Math.min(row.interval_ms + POLL_INTERVAL, MINUTE) : row.interval_ms
      this.#db
        .prepare('UPDATE server_requests SET next_poll=?,interval_ms=? WHERE id=?')
        .run(now + interval, interval, row.id)
      return early
        ? { status: 'slow_down', intervalSeconds: interval / 1000 }
        : { status: 'pending' }
    })
  }

  closeServerRequest(claim) {
    this.#transaction(() => {
      const row = this.#claimed(claim)
      this.#db.prepare("UPDATE server_requests SET status='closed' WHERE id=?").run(row.id)
    })
  }
}
