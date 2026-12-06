import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BrowserAuthTabCoordinator } from '../src/auth/AuthTabCoordinator.ts'
import { AuthSessionManager } from '../src/auth/AuthSessionManager.ts'

function createLockManager() {
  let tail = Promise.resolve()
  const requests = []
  return {
    requests,
    request(name, options, callback) {
      requests.push({ name, options })
      const result = tail.then(callback)
      tail = result.then(() => undefined, () => undefined)
      return result
    },
  }
}

function createBroadcastHub() {
  const channels = new Set()
  return {
    createChannel() {
      const channel = {
        onmessage: null,
        closed: false,
        postMessage(message) {
          for (const receiver of channels) {
            if (receiver !== channel && !receiver.closed) {
              queueMicrotask(() => receiver.onmessage?.({ data: message }))
            }
          }
        },
        close() {
          channel.closed = true
          channels.delete(channel)
        },
      }
      channels.add(channel)
      return channel
    },
    get channels() { return channels },
  }
}

function createTestChannel() {
  return { onmessage: null, postMessage() {}, close() {} }
}

function createManager(coordinator, accessToken, overrides = {}) {
  const user = {
    id: 'user-id', email: 'person@example.com', is_active: true, is_verified: false,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  }
  const api = {
    async bootstrapCsrf() { return 'proof-held-only-in-tab' },
    async refresh() { return { access_token: `${accessToken}-restored` } },
    async getCurrentUser() { return user },
    async login() { return { access_token: `${accessToken}-login` } },
    async logout() {},
    async logoutAll() {},
    ...overrides,
  }
  let currentToken = null
  const manager = new AuthSessionManager(api, (token) => { currentToken = token }, coordinator)
  return { manager, getToken: () => currentToken }
}

test('Web Lock is exclusive and held until its operation settles', async () => {
  const locks = createLockManager()
  const coordinator = new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: createTestChannel,
  })
  let finishFirst
  const order = []
  const first = coordinator.withCookieMutationLock(() => {
    order.push('first-start')
    return new Promise((resolve) => { finishFirst = () => { order.push('first-end'); resolve('done') } })
  })
  const second = coordinator.withCookieMutationLock(async () => {
    order.push('second-start')
  })

  await Promise.resolve()
  assert.deepEqual(order, ['first-start'])
  finishFirst()
  await Promise.all([first, second])

  assert.deepEqual(order, ['first-start', 'first-end', 'second-start'])
  assert.equal(locks.requests[0].name, locks.requests[1].name)
  assert.deepEqual(locks.requests[0].options, { mode: 'exclusive' })
})

test('two startup restorations bootstrap the latest cookie after acquiring the shared lock', async () => {
  const locks = createLockManager()
  const hub = createBroadcastHub()
  let currentRefreshCookie = 'generation-0'
  const observedCookies = []
  const makeCoordinator = () => new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: () => hub.createChannel(),
  })
  const makeApi = () => ({
    async bootstrapCsrf() {
      observedCookies.push(currentRefreshCookie)
      return `proof:${currentRefreshCookie}`
    },
    async refresh(proof) {
      const suppliedCookie = proof.slice('proof:'.length)
      if (suppliedCookie !== currentRefreshCookie) throw new Error('refresh token reuse')
      currentRefreshCookie = `generation-${Number(currentRefreshCookie.slice(-1)) + 1}`
      return { access_token: `access-${currentRefreshCookie}` }
    },
    async getCurrentUser() {
      return {
        id: 'user', email: 'person@example.com', is_active: true, is_verified: false,
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      }
    },
    async login() { return { access_token: 'access-login' } },
    async logout() {},
    async logoutAll() {},
  })
  const first = new AuthSessionManager(makeApi(), () => {}, makeCoordinator())
  const second = new AuthSessionManager(makeApi(), () => {}, makeCoordinator())

  const [firstSnapshot, secondSnapshot] = await Promise.all([first.restore(), second.restore()])

  assert.deepEqual(observedCookies, ['generation-0', 'generation-1'])
  assert.equal(currentRefreshCookie, 'generation-2')
  assert.equal(firstSnapshot.status, 'authenticated')
  assert.equal(secondSnapshot.status, 'authenticated')
})

test('refresh fails safely without Web Locks and never starts bootstrap', async () => {
  let bootstrapCalls = 0
  const coordinator = new BrowserAuthTabCoordinator({
    getLockManager: () => undefined,
    createChannel: createTestChannel,
  })
  const { manager } = createManager(coordinator, 'tab', {
    async bootstrapCsrf() {
      bootstrapCalls += 1
      return 'should-not-be-called'
    },
  })

  await manager.restore()

  assert.equal(bootstrapCalls, 0)
  assert.equal(manager.getSnapshot().status, 'unauthenticated')
})

test('refresh fails safely when cross-tab notifications are unavailable', async () => {
  let lockRequests = 0
  let bootstrapCalls = 0
  const coordinator = new BrowserAuthTabCoordinator({
    getLockManager: () => ({
      async request(_name, _options, operation) {
        lockRequests += 1
        return operation()
      },
    }),
    createChannel: () => undefined,
  })
  const { manager } = createManager(coordinator, 'tab', {
    async bootstrapCsrf() {
      bootstrapCalls += 1
      return 'must-not-run'
    },
  })

  await manager.restore()

  assert.equal(lockRequests, 0)
  assert.equal(bootstrapCalls, 0)
  assert.equal(manager.getSnapshot().status, 'unauthenticated')
})

test('confirmed logout and logout-all clear authentication in other tabs without sensitive messages', async () => {
  const hub = createBroadcastHub()
  const locks = createLockManager()
  const makeCoordinator = () => new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: () => hub.createChannel(),
    now: () => 100,
  })
  const first = createManager(makeCoordinator(), 'first')
  const second = createManager(makeCoordinator(), 'second')
  const sentMessages = []

  first.manager.startCrossTabCoordination()
  second.manager.startCrossTabCoordination()
  await Promise.all([first.manager.restore(), second.manager.restore()])
  assert.equal(first.manager.getSnapshot().status, 'authenticated')
  assert.equal(second.manager.getSnapshot().status, 'authenticated')

  // Capture the minimal event shape from the channel without placing auth data in it.
  const captureChannel = hub.createChannel()
  captureChannel.onmessage = (event) => sentMessages.push(event.data)
  await first.manager.logoutCurrentSession()
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(first.manager.getSnapshot().status, 'unauthenticated')
  assert.equal(second.manager.getSnapshot().status, 'unauthenticated')
  assert.equal(second.manager.getSnapshot().user, null)
  assert.equal(second.getToken(), null)
  assert.deepEqual(sentMessages.at(-1), { type: 'logout', occurredAt: 100 })
  assert.equal(Object.keys(sentMessages.at(-1)).some((key) => /token|cookie|user|proof/i.test(key)), false)

  const third = createManager(makeCoordinator(), 'third')
  const fourth = createManager(makeCoordinator(), 'fourth')
  third.manager.startCrossTabCoordination()
  fourth.manager.startCrossTabCoordination()
  await Promise.all([third.manager.restore(), fourth.manager.restore()])
  await third.manager.logoutAllSessions()
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(fourth.manager.getSnapshot().status, 'unauthenticated')
  assert.equal(fourth.getToken(), null)

  first.manager.stopCrossTabCoordination()
  second.manager.stopCrossTabCoordination()
  third.manager.stopCrossTabCoordination()
  fourth.manager.stopCrossTabCoordination()
  captureChannel.close()
})

test('login notification asks other tabs to revalidate without sharing credentials', async () => {
  const hub = createBroadcastHub()
  const locks = createLockManager()
  const makeCoordinator = () => new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: () => hub.createChannel(),
    now: () => 200,
  })
  const first = createManager(makeCoordinator(), 'first')
  const second = createManager(makeCoordinator(), 'second')
  first.manager.startCrossTabCoordination()
  second.manager.startCrossTabCoordination()
  await Promise.all([first.manager.restore(), second.manager.restore()])

  await first.manager.login({ email: 'person@example.com', password: 'not-a-real-secret' })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(second.manager.getSnapshot().status, 'unauthenticated')
  assert.equal(second.manager.getSnapshot().user, null)
  assert.match(second.manager.getSnapshot().notice, /changed in another tab/i)
  assert.equal(second.getToken(), null)
  first.manager.stopCrossTabCoordination()
  second.manager.stopCrossTabCoordination()
})

test('unavailable BroadcastChannel degrades gracefully during subscribe and broadcast without throwing', () => {
  const coordinator = new BrowserAuthTabCoordinator({
    getLockManager: () => undefined,
    createChannel: () => undefined,
  })
  const received = []
  const unsubscribe = coordinator.subscribe((event) => received.push(event))

  assert.doesNotThrow(() => coordinator.broadcast('logout'))
  assert.doesNotThrow(() => unsubscribe())
  assert.deepEqual(received, [])
})

test('channel close and invalid or untrusted broadcast payloads are handled safely', () => {
  const hub = createBroadcastHub()
  const sender = hub.createChannel()
  const coordinator = new BrowserAuthTabCoordinator({
    getLockManager: () => undefined,
    createChannel: () => hub.createChannel(),
    now: () => 500,
  })
  const received = []
  const unsubscribe = coordinator.subscribe((event) => received.push(event))
  assert.equal(hub.channels.size, 2)

  sender.postMessage(null)
  sender.postMessage({ type: 'unknown', occurredAt: 500 })
  sender.postMessage({ type: 'logout', occurredAt: -1 })
  sender.postMessage({ type: 'logout', occurredAt: 70_000 })
  sender.postMessage({
    type: 'logout-all',
    occurredAt: 499,
    access_token: 'must-be-stripped',
    email: 'person@example.com',
  })

  return new Promise((resolve) => setImmediate(resolve)).then(() => {
    assert.deepEqual(received, [{ type: 'logout-all', occurredAt: 499 }])
    unsubscribe()
    assert.equal(hub.channels.size, 1)
    sender.close()
  })
})

test('postMessage failures after server logout do not cause false logout_uncertain state', async () => {
  const locks = createLockManager()
  const coordinator = new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: () => ({
      onmessage: null,
      postMessage() { throw new Error('channel closed') },
      close() {},
    }),
  })
  const { manager, getToken } = createManager(coordinator, 'tab')
  await manager.restore()
  await manager.logoutCurrentSession()

  assert.equal(manager.getSnapshot().status, 'unauthenticated')
  assert.equal(getToken(), null)
})

test('uncertain or failed logout never broadcasts a confirmed logout to other tabs', async () => {
  const hub = createBroadcastHub()
  const locks = createLockManager()
  const makeCoordinator = () => new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: () => hub.createChannel(),
    now: () => 300,
  })
  const first = createManager(makeCoordinator(), 'first', {
    async logout() { throw new TypeError('response interrupted') },
  })
  const second = createManager(makeCoordinator(), 'second')
  first.manager.startCrossTabCoordination()
  second.manager.startCrossTabCoordination()
  await Promise.all([first.manager.restore(), second.manager.restore()])

  await assert.rejects(first.manager.logoutCurrentSession(), TypeError)
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(first.manager.getSnapshot().status, 'logout_uncertain')
  assert.equal(second.manager.getSnapshot().status, 'authenticated')
  assert.equal(second.getToken(), 'second-restored')
  first.manager.stopCrossTabCoordination()
  second.manager.stopCrossTabCoordination()
})

test('queued restore aborts before refresh when a cross-tab logout arrives while waiting for the lock', async () => {
  const hub = createBroadcastHub()
  const locks = createLockManager()
  const makeCoordinator = () => new BrowserAuthTabCoordinator({
    getLockManager: () => locks,
    createChannel: () => hub.createChannel(),
    now: () => 400,
  })
  let finishFirstLogout
  let secondBootstrapCalls = 0
  let secondRefreshCalls = 0
  const first = createManager(makeCoordinator(), 'first', {
    logout() {
      return new Promise((resolve) => { finishFirstLogout = resolve })
    },
  })
  const second = createManager(makeCoordinator(), 'second', {
    async bootstrapCsrf() { secondBootstrapCalls += 1; return 'proof' },
    async refresh() { secondRefreshCalls += 1; return { access_token: 'unexpected' } },
  })
  first.manager.startCrossTabCoordination()
  second.manager.startCrossTabCoordination()
  await first.manager.restore()

  const logoutPromise = first.manager.logoutCurrentSession()
  await Promise.resolve()
  const restorePromise = second.manager.restore()
  await Promise.resolve()
  finishFirstLogout()
  await Promise.all([logoutPromise, restorePromise])

  assert.equal(secondBootstrapCalls, 0)
  assert.equal(secondRefreshCalls, 0)
  assert.equal(second.manager.getSnapshot().status, 'unauthenticated')
  assert.equal(second.getToken(), null)
  first.manager.stopCrossTabCoordination()
  second.manager.stopCrossTabCoordination()
})
