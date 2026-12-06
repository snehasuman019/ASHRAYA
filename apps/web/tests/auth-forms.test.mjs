import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { ApiError } from '../src/api/client.ts'
import {
  getAuthErrorMessage,
  loginAndStoreAccessToken,
  registerAccount,
  validateLoginFields,
  validateRegistrationFields,
} from '../src/auth/authForms.ts'
import { clearAccessToken, getAccessToken } from '../src/auth/accessTokenStore.ts'
import { SubmissionGate } from '../src/auth/SubmissionGate.ts'

const originalFetch = globalThis.fetch
const originalLocksDescriptor = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks')
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalBroadcastChannelDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel')

function enableWebLocksForTest() {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    configurable: true,
    value: class TestBroadcastChannel {
      onmessage = null
      postMessage() {}
      close() {}
    },
  })
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: { request: (_name, _options, operation) => operation() },
  })
}

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalLocksDescriptor) {
    Object.defineProperty(globalThis.navigator, 'locks', originalLocksDescriptor)
  } else {
    delete globalThis.navigator.locks
  }
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor)
  } else {
    delete globalThis.window
  }
  if (originalBroadcastChannelDescriptor) {
    Object.defineProperty(globalThis, 'BroadcastChannel', originalBroadcastChannelDescriptor)
  } else {
    delete globalThis.BroadcastChannel
  }
  clearAccessToken()
})

test('successful login saves the access token in memory only', async () => {
  enableWebLocksForTest()
  globalThis.fetch = async (input, init) => {
    assert.equal(init.credentials, 'include')
    if (input.endsWith('/auth/login')) {
      assert.deepEqual(JSON.parse(init.body), {
        email: 'person@example.com',
        password: 'valid-test-password',
      })
      return Response.json({
        access_token: 'in-memory-access-value',
        token_type: 'bearer',
        expires_in: 1800,
      })
    }
    assert.equal(input.endsWith('/users/me'), true)
    assert.equal(init.headers.get('Authorization'), 'Bearer in-memory-access-value')
    return Response.json({
      id: 'user-id',
      email: 'person@example.com',
      is_active: true,
      is_verified: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    })
  }

  await loginAndStoreAccessToken({
    email: ' person@example.com ',
    password: 'valid-test-password',
  })

  assert.equal(getAccessToken(), 'in-memory-access-value')
})

test('invalid login credentials remain unauthenticated and map to a friendly error', async () => {
  enableWebLocksForTest()
  globalThis.fetch = async () =>
    Response.json({ detail: 'Incorrect email or password.' }, { status: 401 })

  await assert.rejects(
    loginAndStoreAccessToken({ email: 'person@example.com', password: 'wrong-test-password' }),
    (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(getAuthErrorMessage(error, 'login'), 'That email and password combination was not recognized.')
      return true
    },
  )
  assert.equal(getAccessToken(), null)
})

test('registration sends only the backend-supported fields and creates no auth token', async () => {
  let submittedBody
  globalThis.fetch = async (_input, init) => {
    submittedBody = JSON.parse(init.body)
    return Response.json(
      {
        id: 'user-id',
        email: 'person@example.com',
        is_active: true,
        is_verified: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      { status: 201 },
    )
  }

  const account = await registerAccount({
    email: 'person@example.com',
    password: 'long-enough-test-password',
  })

  assert.deepEqual(submittedBody, {
    email: 'person@example.com',
    password: 'long-enough-test-password',
  })
  assert.equal(account.email, 'person@example.com')
  assert.equal('access_token' in account, false)
  assert.equal(getAccessToken(), null)
})

test('backend registration validation errors receive a useful message', async () => {
  globalThis.fetch = async () =>
    Response.json(
      { detail: [{ msg: 'password too short', input: 'private-form-value' }] },
      { status: 422 },
    )

  await assert.rejects(registerAccount({ email: 'person@example.com', password: 'short' }), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(getAuthErrorMessage(error, 'register'), 'Check your email and password, then try again.')
    assert.equal(error.detail, undefined)
    return true
  })
})

test('registration validates password confirmation without sending it', () => {
  const errors = validateRegistrationFields(
    'person@example.com',
    'long-enough-test-password',
    'different-password',
  )

  assert.equal(errors.confirmPassword, 'Your passwords do not match.')
})

test('password validation matches backend code-point length limits', () => {
  assert.equal(validateLoginFields('person@example.com', '').password, 'Enter your password.')
  assert.equal(validateRegistrationFields('person@example.com', 'short', 'short').password, 'Use at least 10 characters for your password.')
  assert.deepEqual(validateRegistrationFields('person@example.com', '🔒'.repeat(10), '🔒'.repeat(10)), {})
  assert.equal(validateRegistrationFields('person@example.com', '🔒'.repeat(129), '🔒'.repeat(129)).password, 'Password must be 128 characters or fewer.')
})

test('submission gate shows loading and ignores duplicate submissions', async () => {
  const gate = new SubmissionGate()
  const loadingStates = []
  let actionCount = 0
  let finishFirstAction
  const firstAction = gate.run(
    () => {
      actionCount += 1
      return new Promise((resolve) => {
        finishFirstAction = resolve
      })
    },
    (pending) => loadingStates.push(pending),
  )

  const duplicateAccepted = await gate.run(async () => {
    actionCount += 1
  }, (pending) => loadingStates.push(pending))

  assert.equal(duplicateAccepted, false)
  assert.equal(actionCount, 1)
  assert.deepEqual(loadingStates, [true])

  finishFirstAction()
  assert.equal(await firstAction, true)
  assert.deepEqual(loadingStates, [true, false])
})
