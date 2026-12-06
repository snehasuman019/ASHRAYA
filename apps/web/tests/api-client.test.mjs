import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import {
  API_BASE_URL,
  ApiError,
  apiRequest,
  authApi,
  resolveApiBaseUrl,
} from '../src/api/client.ts'
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
  subscribeToAccessToken,
} from '../src/auth/accessTokenStore.ts'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  clearAccessToken()
})

test('uses the local development API base URL by default', () => {
  assert.equal(API_BASE_URL, 'http://localhost:8001/api/v1')
  assert.equal(resolveApiBaseUrl('https://api.example.test/api/v1/', true), 'https://api.example.test/api/v1')
  assert.equal(resolveApiBaseUrl('http://localhost:8001/api/v1', false), 'http://localhost:8001/api/v1')
})

test('rejects insecure production, malformed, and unsupported API URLs', () => {
  assert.throws(() => resolveApiBaseUrl('http://api.example.test/api/v1', true), /HTTPS/)
  assert.throws(() => resolveApiBaseUrl('https://[invalid/api/v1', true), /valid HTTPS API URL/)
  assert.throws(() => resolveApiBaseUrl('https://api.example.test/not-api', true), /valid HTTPS API URL|end with \/api\/v1/)
  assert.throws(() => resolveApiBaseUrl('javascript://api.example.test/api/v1', false), /valid HTTPS API URL|HTTPS/)
  assert.throws(() => resolveApiBaseUrl('https://user:password@api.example.test/api/v1', true), /HTTPS API URL|end with \/api\/v1/)
  assert.throws(() => resolveApiBaseUrl('https://@api.example.test/api/v1', true), /HTTPS API URL|end with \/api\/v1/)
})

test('sends credentialed JSON requests and an in-memory bearer token', async () => {
  setAccessToken('memory-access-token')
  let capturedRequest
  globalThis.fetch = async (input, init) => {
    capturedRequest = { input, init }
    return Response.json({ ok: true })
  }

  const result = await apiRequest('/users/me', {
    method: 'POST',
    body: { example: true },
  })

  assert.deepEqual(result, { ok: true })
  assert.equal(capturedRequest.input, `${API_BASE_URL}/users/me`)
  assert.equal(capturedRequest.init.credentials, 'include')
  assert.equal(capturedRequest.init.headers.get('Authorization'), 'Bearer memory-access-token')
  assert.equal(capturedRequest.init.headers.get('Content-Type'), 'application/json')
  assert.equal(capturedRequest.init.body, '{"example":true}')
})

test('keeps access tokens in memory and notifies subscribers', () => {
  let notifications = 0
  const unsubscribe = subscribeToAccessToken(() => {
    notifications += 1
  })

  setAccessToken('memory-only-value')
  assert.equal(getAccessToken(), 'memory-only-value')
  clearAccessToken()
  unsubscribe()

  assert.equal(getAccessToken(), null)
  assert.equal(notifications, 2)
})

test('token store has no local or session storage persistence', async () => {
  const source = await readFile(
    new URL('../src/auth/accessTokenStore.ts', import.meta.url),
    'utf8',
  )

  assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie/)
})

test('bootstrap reads the CSRF response header and includes credentials', async () => {
  let capturedRequest
  globalThis.fetch = async (input, init) => {
    capturedRequest = { input, init }
    return new Response(null, {
      status: 204,
      headers: {
        'X-CSRF-Token': 'csrf-proof-test-value',
        'Set-Cookie': 'ashraya_refresh=not-readable-by-browser-javascript',
      },
    })
  }

  const csrfProof = await authApi.bootstrapCsrf()

  assert.equal(csrfProof, 'csrf-proof-test-value')
  assert.equal(capturedRequest.input, `${API_BASE_URL}/auth/csrf`)
  assert.equal(capturedRequest.init.credentials, 'include')
})

test('refresh sends the CSRF header without a retry or token persistence', async () => {
  let callCount = 0
  let capturedRequest
  globalThis.fetch = async (input, init) => {
    callCount += 1
    capturedRequest = { input, init }
    return Response.json({ access_token: 'next-memory-token', token_type: 'bearer', expires_in: 1800 })
  }

  const result = await authApi.refresh('csrf-proof-test-value')

  assert.equal(callCount, 1)
  assert.equal(capturedRequest.input, `${API_BASE_URL}/auth/refresh`)
  assert.equal(capturedRequest.init.credentials, 'include')
  assert.equal(capturedRequest.init.headers.get('X-CSRF-Token'), 'csrf-proof-test-value')
  assert.equal(getAccessToken(), null)
  assert.equal(result.token_type, 'bearer')
})

test('logout endpoints use bearer authorization and credentialed POST without CSRF headers', async () => {
  setAccessToken('logout-access-value')
  const requests = []
  globalThis.fetch = async (input, init) => {
    requests.push({ input, init })
    return new Response(null, { status: 204 })
  }

  await authApi.logout()
  await authApi.logoutAll()

  assert.deepEqual(requests.map(({ input }) => input), [
    `${API_BASE_URL}/auth/logout`,
    `${API_BASE_URL}/auth/logout-all`,
  ])
  for (const { init } of requests) {
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'include')
    assert.equal(init.headers.get('Authorization'), 'Bearer logout-access-value')
    assert.equal(init.headers.has('X-CSRF-Token'), false)
  }
})

test('maps backend detail errors to a typed ApiError', async () => {
  globalThis.fetch = async () =>
    Response.json({ detail: 'Invalid authentication.' }, { status: 401 })

  await assert.rejects(
    apiRequest('/auth/refresh'),
    (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 401)
      assert.equal(error.detail, 'Invalid authentication.')
      return true
    },
  )
})

test('does not surface validation bodies that may echo submitted credentials', async () => {
  globalThis.fetch = async () =>
    Response.json(
      { detail: [{ msg: 'invalid input', input: 'sensitive-submitted-value' }] },
      { status: 422 },
    )

  await assert.rejects(apiRequest('/auth/login'), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 422)
    assert.equal(error.detail, undefined)
    assert.equal(error.message, 'API request failed with status 422.')
    return true
  })
})
