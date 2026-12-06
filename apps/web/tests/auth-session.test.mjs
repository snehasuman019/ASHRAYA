import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { ApiError } from '../src/api/client.ts'
import { AuthSessionManager } from '../src/auth/AuthSessionManager.ts'
import { resolveAppRoute } from '../src/auth/routeAccess.ts'

const user = {
  id: 'user-id',
  email: 'person@example.com',
  is_active: true,
  is_verified: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function createManager(overrides = {}) {
  const calls = []
  let storedAccessToken = null
  const api = {
    async bootstrapCsrf() {
      calls.push('csrf')
      return 'csrf-proof-test-value'
    },
    async refresh(proof) {
      calls.push(['refresh', proof])
      return { access_token: 'restored-access-value' }
    },
    async getCurrentUser() {
      calls.push('me')
      return user
    },
    async login() {
      calls.push('login')
      return { access_token: 'login-access-value' }
    },
    async logout() {
      calls.push('logout')
    },
    async logoutAll() {
      calls.push('logout-all')
    },
    ...overrides,
  }
  const coordinator = overrides.coordinator ?? {
    async withCookieMutationLock(operation) { return operation() },
    subscribe() { return () => {} },
    broadcast() {},
  }
  const manager = new AuthSessionManager(api, (token) => {
    storedAccessToken = token
  }, coordinator)
  return {
    manager,
    calls,
    getStoredAccessToken: () => storedAccessToken,
  }
}

test('startup restores through CSRF bootstrap, refresh, then current-user lookup', async () => {
  const { manager, calls, getStoredAccessToken } = createManager()

  const snapshot = await manager.restore()

  assert.deepEqual(calls, ['csrf', ['refresh', 'csrf-proof-test-value'], 'me'])
  assert.equal(snapshot.status, 'authenticated')
  assert.equal(snapshot.user.email, 'person@example.com')
  assert.equal(getStoredAccessToken(), 'restored-access-value')
})

test('a missing refresh cookie becomes unauthenticated without exposing backend detail', async () => {
  const { manager, calls, getStoredAccessToken } = createManager({
    async bootstrapCsrf() {
      calls.push('csrf')
      throw new ApiError(401, 'backend-specific detail')
    },
  })

  const snapshot = await manager.restore()

  assert.equal(snapshot.status, 'unauthenticated')
  assert.equal(snapshot.notice, null)
  assert.deepEqual(calls, ['csrf'])
  assert.equal(getStoredAccessToken(), null)
})

test('expired or revoked refresh credentials become unauthenticated', async () => {
  const { manager, getStoredAccessToken } = createManager({
    async refresh() {
      throw new ApiError(401, 'generic backend authentication failure')
    },
  })

  const snapshot = await manager.restore()

  assert.equal(snapshot.status, 'unauthenticated')
  assert.equal(snapshot.notice, null)
  assert.equal(getStoredAccessToken(), null)
})

test('CSRF bootstrap failure does not attempt refresh and reports a generic notice', async () => {
  const { manager, calls, getStoredAccessToken } = createManager({
    async bootstrapCsrf() {
      calls.push('csrf')
      throw new ApiError(403, 'origin or CSRF detail')
    },
  })

  const snapshot = await manager.restore()

  assert.equal(snapshot.status, 'unauthenticated')
  assert.match(snapshot.notice, /could not restore your saved session/i)
  assert.deepEqual(calls, ['csrf'])
  assert.equal(getStoredAccessToken(), null)
})

test('refresh network failure is handled without claiming a restored session', async () => {
  const { manager, getStoredAccessToken } = createManager({
    async refresh() {
      throw new TypeError('network unavailable')
    },
  })

  const snapshot = await manager.restore()

  assert.equal(snapshot.status, 'unauthenticated')
  assert.match(snapshot.notice, /could not restore your saved session/i)
  assert.equal(getStoredAccessToken(), null)
})

test('concurrent startup calls share one restoration including Strict Mode remounts', async () => {
  let finishCsrf
  let csrfCalls = 0
  const { manager, calls } = createManager({
    bootstrapCsrf() {
      csrfCalls += 1
      calls.push('csrf')
      return new Promise((resolve) => {
        finishCsrf = resolve
      })
    },
  })

  const firstRestore = manager.restore()
  const secondRestore = manager.restore()
  assert.equal(manager.getSnapshot().status, 'initializing')
  assert.equal(csrfCalls, 1)

  finishCsrf('csrf-proof-test-value')
  const [first, second] = await Promise.all([firstRestore, secondRestore])

  assert.equal(first.status, 'authenticated')
  assert.equal(second, first)
  assert.equal(csrfCalls, 1)
})

test('simultaneous retries share one in-flight refresh operation', async () => {
  let finishCsrf
  let csrfCalls = 0
  const { manager } = createManager({
    bootstrapCsrf() {
      csrfCalls += 1
      return new Promise((resolve) => { finishCsrf = resolve })
    },
  })

  const first = manager.retryRestore()
  const second = manager.retryRestore()
  finishCsrf('csrf-proof-test-value')
  const [firstResult, secondResult] = await Promise.all([first, second])

  assert.equal(csrfCalls, 1)
  assert.equal(firstResult, secondResult)
  assert.equal(firstResult.status, 'authenticated')
})

test('restore and retryRestore share the same in-flight operation', async () => {
  let finishCsrf
  let csrfCalls = 0
  const { manager } = createManager({
    bootstrapCsrf() {
      csrfCalls += 1
      return new Promise((resolve) => { finishCsrf = resolve })
    },
  })

  const first = manager.restore()
  const second = manager.retryRestore()
  finishCsrf('csrf-proof-test-value')
  const [firstResult, secondResult] = await Promise.all([first, second])

  assert.equal(csrfCalls, 1)
  assert.equal(firstResult, secondResult)
})

test('a rejected restoration settles and a later explicit retry can succeed', async () => {
  let attempts = 0
  const { manager } = createManager({
    async bootstrapCsrf() {
      attempts += 1
      if (attempts === 1) throw new TypeError('network unavailable')
      return 'csrf-proof-test-value'
    },
  })

  const failed = await manager.restore()
  const retried = await manager.retryRestore()

  assert.equal(failed.status, 'unauthenticated')
  assert.equal(retried.status, 'authenticated')
  assert.equal(attempts, 2)
})

test('a stale restoration cannot overwrite a newer successful login', async () => {
  let finishCsrf
  let refreshCalls = 0
  const { manager, getStoredAccessToken } = createManager({
    bootstrapCsrf() {
      return new Promise((resolve) => { finishCsrf = resolve })
    },
    async refresh() {
      refreshCalls += 1
      return { access_token: 'stale-restoration-token' }
    },
  })

  const staleRestore = manager.restore()
  await manager.login({ email: 'person@example.com', password: 'test-password' })
  finishCsrf('csrf-proof-test-value')
  await staleRestore

  assert.equal(refreshCalls, 0)
  assert.equal(getStoredAccessToken(), 'login-access-value')
  assert.equal(manager.getSnapshot().status, 'authenticated')
})

test('a stale restoration cannot overwrite a newer confirmed logout', async () => {
  let finishCsrf
  let refreshCalls = 0
  const { manager, getStoredAccessToken } = createManager({
    bootstrapCsrf() {
      return new Promise((resolve) => { finishCsrf = resolve })
    },
    async refresh() {
      refreshCalls += 1
      return { access_token: 'stale-token' }
    },
  })

  const staleRestore = manager.restore()
  await manager.logoutCurrentSession()
  finishCsrf('csrf-proof-test-value')
  await staleRestore

  assert.equal(refreshCalls, 0)
  assert.equal(getStoredAccessToken(), null)
  assert.equal(manager.getSnapshot().status, 'unauthenticated')
})

test('an older cross-tab message cannot overwrite a newer local login', async () => {
  const listeners = new Set()
  const coordinator = {
    async withCookieMutationLock(operation) { return operation() },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    broadcast() {},
  }
  const { manager, getStoredAccessToken } = createManager({ coordinator })
  manager.startCrossTabCoordination()
  await manager.login({ email: 'person@example.com', password: 'test-password' })

  for (const listener of listeners) listener({ type: 'logout-all', occurredAt: 1 })

  assert.equal(manager.getSnapshot().status, 'authenticated')
  assert.equal(getStoredAccessToken(), 'login-access-value')
  manager.stopCrossTabCoordination()
})

test('stale cross-tab event arriving while login is in flight inside the lock does not abort login', async () => {
  const listeners = new Set()
  const broadcasts = []
  const coordinator = {
    async withCookieMutationLock(operation) { return operation() },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    broadcast(type) { broadcasts.push(type) },
  }
  let finishLogin
  const { manager, getStoredAccessToken } = createManager({
    coordinator,
    login() {
      return new Promise((resolve) => { finishLogin = resolve })
    },
  })
  manager.startCrossTabCoordination()
  const staleBeforeLock = Date.now() - 1_000

  const loginPromise = manager.login({ email: 'person@example.com', password: 'test-password' })
  await Promise.resolve()
  for (const listener of listeners) listener({ type: 'logout', occurredAt: staleBeforeLock })
  finishLogin({ access_token: 'fresh-login-token' })
  await loginPromise

  assert.equal(manager.getSnapshot().status, 'authenticated')
  assert.equal(getStoredAccessToken(), 'fresh-login-token')
  assert.deepEqual(broadcasts, ['login'])
  manager.stopCrossTabCoordination()
})

test('retryRestore skips unnecessary refresh when already authenticated', async () => {
  let bootstrapCalls = 0
  const { manager } = createManager({
    async bootstrapCsrf() {
      bootstrapCalls += 1
      return 'csrf-proof-test-value'
    },
  })
  await manager.restore()
  assert.equal(bootstrapCalls, 1)

  const snapshot = await manager.retryRestore()
  assert.equal(snapshot.status, 'authenticated')
  assert.equal(bootstrapCalls, 1)
})

test('current-session logout clears memory only after the server confirms success', async () => {
  const { manager, calls, getStoredAccessToken } = createManager()
  await manager.login({ email: 'person@example.com', password: 'test-password' })
  assert.equal(getStoredAccessToken(), 'login-access-value')

  await manager.logoutCurrentSession()

  assert.equal(calls.at(-1), 'logout')
  assert.equal(getStoredAccessToken(), null)
  assert.equal(manager.getSnapshot().status, 'unauthenticated')
  assert.equal(manager.getSnapshot().notice, 'You have signed out of this device.')
})

test('logout-all clears memory after the server confirms success', async () => {
  const { manager, calls, getStoredAccessToken } = createManager()
  await manager.login({ email: 'person@example.com', password: 'test-password' })

  await manager.logoutAllSessions()

  assert.equal(calls.at(-1), 'logout-all')
  assert.equal(getStoredAccessToken(), null)
  assert.equal(manager.getSnapshot().status, 'unauthenticated')
  assert.equal(manager.getSnapshot().notice, 'You have signed out on all devices.')
})

test('logout network failure preserves authenticated state and the in-memory token', async () => {
  let serverRevoked = false
  const { manager, getStoredAccessToken } = createManager({
    async logout() {
      assert.equal(serverRevoked, false)
      throw new TypeError('network unavailable')
    },
  })
  await manager.login({ email: 'person@example.com', password: 'test-password' })

  await assert.rejects(manager.logoutCurrentSession(), TypeError)

  assert.equal(getStoredAccessToken(), 'login-access-value')
  assert.equal(serverRevoked, false)
  assert.equal(manager.getSnapshot().status, 'logout_uncertain')
  assert.equal(manager.getSnapshot().user, null)
  assert.equal(manager.getSnapshot().uncertainLogout, 'current')
  assert.doesNotMatch(manager.getSnapshot().notice, /session may still be active/i)
})

test('server revocation followed by an interrupted response enters uncertain state without claiming success', async () => {
  let serverRevoked = false
  const { manager, getStoredAccessToken } = createManager({
    async logoutAll() {
      serverRevoked = true
      throw new TypeError('response interrupted')
    },
  })
  await manager.login({ email: 'person@example.com', password: 'test-password' })

  await assert.rejects(manager.logoutAllSessions(), TypeError)

  assert.equal(serverRevoked, true)
  assert.equal(manager.getSnapshot().status, 'logout_uncertain')
  assert.equal(manager.getSnapshot().uncertainLogout, 'all')
  assert.equal(manager.getSnapshot().user, null)
  assert.equal(getStoredAccessToken(), 'login-access-value')
})

test('explicit uncertain-logout revalidation can restore the session', async () => {
  const { manager, getStoredAccessToken } = createManager({
    async logout() { throw new TypeError('response interrupted') },
    async refresh() { return { access_token: 'revalidated-access-value' } },
  })
  await manager.login({ email: 'person@example.com', password: 'test-password' })
  await assert.rejects(manager.logoutCurrentSession(), TypeError)

  const recovered = await manager.revalidateAfterUncertainLogout()

  assert.equal(recovered.status, 'authenticated')
  assert.equal(recovered.user.email, 'person@example.com')
  assert.equal(getStoredAccessToken(), 'revalidated-access-value')
})

test('failed explicit revalidation retains uncertain state and the in-memory token', async () => {
  const { manager, getStoredAccessToken } = createManager({
    async logout() { throw new TypeError('response interrupted') },
    async bootstrapCsrf() { throw new TypeError('network unavailable') },
  })
  await manager.login({ email: 'person@example.com', password: 'test-password' })
  await assert.rejects(manager.logoutCurrentSession(), TypeError)

  const snapshot = await manager.revalidateAfterUncertainLogout()

  assert.equal(snapshot.status, 'logout_uncertain')
  assert.equal(snapshot.user, null)
  assert.equal(snapshot.uncertainLogout, 'current')
  assert.match(snapshot.notice, /could not recheck/i)
  assert.equal(getStoredAccessToken(), 'login-access-value')
})

test('continue-to-sign-in hides account data and clears only the local token', async () => {
  const { manager, getStoredAccessToken } = createManager({
    async logout() { throw new TypeError('network unavailable') },
  })
  await manager.login({ email: 'person@example.com', password: 'test-password' })
  await assert.rejects(manager.logoutCurrentSession(), TypeError)

  manager.continueToSignIn()

  assert.equal(manager.getSnapshot().status, 'unauthenticated')
  assert.equal(manager.getSnapshot().user, null)
  assert.equal(getStoredAccessToken(), null)
})

test('unauthenticated navigation cannot render the authenticated placeholder', () => {
  assert.deepEqual(resolveAppRoute('/account', 'unauthenticated'), {
    kind: 'redirect',
    to: '/login',
  })
  assert.deepEqual(resolveAppRoute('/account', 'initializing'), {
    kind: 'initializing',
  })
  assert.deepEqual(resolveAppRoute('/account', 'authenticated'), {
    kind: 'authenticated',
  })
  assert.deepEqual(resolveAppRoute('/account', 'logout_uncertain'), {
    kind: 'logout-uncertain',
  })
})

test('auth source has no browser storage persistence or direct cookie access', async () => {
  const sourcePaths = [
    '../src/auth/accessTokenStore.ts',
    '../src/auth/AuthSessionManager.ts',
    '../src/auth/AuthContext.tsx',
  ]
  for (const sourcePath of sourcePaths) {
    const source = await readFile(new URL(sourcePath, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/)
  }
})
