import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App.tsx'
import { ApiError } from '../src/api/client.ts'
import { AuthProvider } from '../src/auth/AuthContext.tsx'
import { AuthSessionManager } from '../src/auth/AuthSessionManager.ts'
import { BrowserAuthTabCoordinator } from '../src/auth/AuthTabCoordinator.ts'

const originalFetch = globalThis.fetch

const profile = {
  id: 'rendered-user',
  email: 'person@example.com',
  is_active: true,
  is_verified: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function createSharedBrowserCoordinatorHarness() {
  let lockTail = Promise.resolve()
  const locks = {
    request<T>(_name: string, _options: { mode: 'exclusive' }, callback: () => Promise<T>): Promise<T> {
      const result = lockTail.then(callback)
      lockTail = result.then(() => undefined, () => undefined)
      return result
    },
  }
  const channels = new Set<{
    onmessage: ((event: MessageEvent<unknown>) => void) | null
    postMessage: (message: unknown) => void
    close: () => void
  }>()
  const createChannel = () => {
    const channel = {
      onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
      postMessage(message: unknown) {
        channels.forEach((receiver) => {
          if (receiver !== channel) {
            queueMicrotask(() => receiver.onmessage?.({ data: message } as MessageEvent<unknown>))
          }
        })
      },
      close() {
        channels.delete(channel)
      },
    }
    channels.add(channel)
    return channel
  }
  return {
    channels,
    createCoordinator: () => new BrowserAuthTabCoordinator({
      getLockManager: () => locks,
      createChannel,
    }),
  }
}

function createCoordinator() {
  const listeners = new Set<(event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) => void>()
  const events: unknown[] = []
  return {
    events,
    withCookieMutationLock: vi.fn(async <T,>(operation: () => Promise<T>) => operation()),
    subscribe(listener: (event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    broadcast(event: unknown) { events.push(event) },
    emit(event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) {
      listeners.forEach((listener) => listener(event))
    },
  }
}

function setup({
  path = '/account',
  api: overrides = {},
  strict = false,
}: {
  path?: string
  api?: Record<string, unknown>
  strict?: boolean
} = {}) {
  const coordinator = createCoordinator()
  const calls: string[] = []
  const api = {
    async bootstrapCsrf() { calls.push('csrf'); return 'csrf-proof' },
    async refresh() { calls.push('refresh'); return { access_token: 'memory-access' } },
    async getCurrentUser() { calls.push('me'); return profile },
    async login() { calls.push('login'); return { access_token: 'login-access' } },
    async logout() { calls.push('logout') },
    async logoutAll() { calls.push('logout-all') },
    ...overrides,
  }
  let token: string | null = null
  const manager = new AuthSessionManager(api as never, (value) => { token = value }, coordinator)
  window.history.replaceState({}, '', path)
  const app = <AuthProvider manager={manager}><App /></AuthProvider>
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app)
  return { ...view, manager, coordinator, calls, getToken: () => token, api }
}

afterEach(() => {
  cleanup()
  globalThis.fetch = originalFetch
  window.history.replaceState({}, '', '/')
})

describe('rendered authentication flow', () => {
  it('shows initialization and hides protected content until refresh completes', async () => {
    let finishBootstrap!: (proof: string) => void
    const calls: string[] = []
    const rendered = setup({
      strict: true,
      api: {
        bootstrapCsrf() {
          calls.push('csrf')
          return new Promise<string>((resolve) => { finishBootstrap = resolve })
        },
      },
    })

    expect(screen.getByText('Restoring your session…')).toBeTruthy()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
    expect(calls).toEqual(['csrf'])

    await act(async () => { finishBootstrap('proof-from-bootstrap') })
    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()
    expect(rendered.getToken()).toBe('memory-access')
    expect(calls).toEqual(['csrf'])
  })

  it('renders authenticated startup after CSRF bootstrap, refresh, and profile lookup', async () => {
    const { calls } = setup()
    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()
    expect(calls).toEqual(['csrf', 'refresh', 'me'])
  })

  it('routes missing sessions from direct /account navigation to login', async () => {
    setup({
      path: '/account',
      api: { async bootstrapCsrf() { throw new ApiError(401, 'generic authentication error') } },
    })

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
  })

  it('handles browser history navigation and keeps the account route guarded', async () => {
    setup({
      path: '/',
      api: { async bootstrapCsrf() { throw new ApiError(401, 'generic authentication error') } },
    })
    const landingHeading = await screen.findByRole('heading', { level: 1 })
    expect(landingHeading.textContent).toContain('Find your place.')
    fireEvent.click(screen.getByRole('link', { name: 'Log in' }))
    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()

    act(() => {
      window.history.pushState({}, '', '/account')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
  })

  it('renders successful logout and clears protected content after server confirmation', async () => {
    const { calls, getToken } = setup()
    await screen.findByText('Welcome back, person@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(calls).toContain('logout')
    expect(getToken()).toBeNull()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
  })

  it('blocks duplicate logout submissions while the first request is pending', async () => {
    let finishLogout!: () => void
    const logout = vi.fn(() => new Promise<void>((resolve) => { finishLogout = resolve }))
    setup({ api: { logout } })
    await screen.findByText('Welcome back, person@example.com')
    const button = screen.getByRole('button', { name: 'Sign out' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(logout).toHaveBeenCalledTimes(1)

    await act(async () => finishLogout())
    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('hides account content and uses uncertain wording after an ambiguous logout', async () => {
    const { getToken } = setup({ api: { async logout() { throw new TypeError('response interrupted') } } })
    await screen.findByText('Welcome back, person@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Check your session' })).toBeTruthy()
    expect(screen.getByText(/could not confirm sign-out/i)).toBeTruthy()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
    expect(screen.queryByText(/session is active/i)).toBeNull()
    expect(screen.queryByText(/session was revoked/i)).toBeNull()
    expect(getToken()).toBe('memory-access')
  })

  it('offers deliberate recovery and continues to sign-in without a silent logout retry', async () => {
    const logout = vi.fn(async () => { throw new TypeError('response interrupted') })
    const refresh = vi.fn(async () => ({ access_token: 'recovered-access' }))
    const { getToken } = setup({ api: { logout, refresh } })
    await screen.findByText('Welcome back, person@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByRole('heading', { name: 'Check your session' })
    expect(logout).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Check session' }))
    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(logout).toHaveBeenCalledTimes(1)
    expect(getToken()).toBe('recovered-access')
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('offers explicit sign-in after an uncertain logout-all without retrying it', async () => {
    const logoutAll = vi.fn(async () => { throw new TypeError('response interrupted') })
    setup({ api: { logoutAll } })
    await screen.findByText('Welcome back, person@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }))
    await screen.findByRole('heading', { name: 'Check your session' })

    fireEvent.click(screen.getByRole('button', { name: 'Continue to sign-in' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(logoutAll).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
  })

  it('updates rendered protected content on a cross-tab logout event', async () => {
    const { coordinator, getToken } = setup()
    await screen.findByText('Welcome back, person@example.com')

    act(() => coordinator.emit({ type: 'logout-all', occurredAt: Date.now() + 1 }))

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
    expect(getToken()).toBeNull()
  })

  it('requires an explicit user action to revalidate after another tab signs in', async () => {
    const { coordinator, getToken } = setup()
    await screen.findByText('Welcome back, person@example.com')

    act(() => coordinator.emit({ type: 'login', occurredAt: Date.now() + 1 }))
    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
    expect(getToken()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Recheck session' }))
    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()
    expect(getToken()).toBe('memory-access')
  })

  it('renders login form, validates fields, toggles password visibility, and clears errors on edit', async () => {
    const login = vi.fn(async () => ({ access_token: 'unused' }))
    setup({
      path: '/login',
      api: {
        async bootstrapCsrf() { throw new ApiError(401, 'no session') },
        login,
      },
    })

    const emailInput = await screen.findByLabelText('Email address') as HTMLInputElement
    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement
    const toggleButton = screen.getByRole('button', { name: 'Show password' })

    expect(passwordInput.type).toBe('password')
    fireEvent.click(toggleButton)
    expect(passwordInput.type).toBe('text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy()

    const form = screen.getByRole('button', { name: 'Sign in' }).closest('form')!
    fireEvent.change(emailInput, { target: { value: '   ' } })
    fireEvent.submit(form)

    expect(screen.getByText('Enter your email address.')).toBeTruthy()
    expect(screen.getByText('Enter your password.')).toBeTruthy()
    expect(emailInput.getAttribute('aria-invalid')).toBe('true')
    expect(passwordInput.getAttribute('aria-invalid')).toBe('true')
    expect(login).not.toHaveBeenCalled()

    fireEvent.change(emailInput, { target: { value: 'person@example.com' } })
    fireEvent.change(passwordInput, { target: { value: 'valid-password' } })
    expect(screen.queryByText('Enter your email address.')).toBeNull()
    expect(screen.queryByText('Enter your password.')).toBeNull()
  })

  it('signs in successfully, stores the token in memory, and navigates to /account', async () => {
    const login = vi.fn(async () => ({ access_token: 'login-memory-token' }))
    const { getToken } = setup({
      path: '/login',
      api: {
        async bootstrapCsrf() { throw new ApiError(401, 'no session') },
        login,
      },
    })

    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: ' person@example.com ' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'valid-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()
    expect(login).toHaveBeenCalledWith({ email: 'person@example.com', password: 'valid-password' })
    expect(window.location.pathname).toBe('/account')
    expect(getToken()).toBe('login-memory-token')
  })

  it('displays friendly errors for failed login and keeps protected content hidden', async () => {
    const login = vi.fn()
      .mockRejectedValueOnce(new ApiError(401, 'Incorrect credentials'))
      .mockRejectedValueOnce(new ApiError(403, 'Inactive user'))
    const { getToken } = setup({
      path: '/login',
      api: {
        async bootstrapCsrf() { throw new ApiError(401, 'no session') },
        login,
      },
    })

    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'person@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('not recognized')
    expect(getToken()).toBeNull()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toContain('not currently active')
    expect(getToken()).toBeNull()
  })

  it('blocks duplicate login submissions while the first request is pending', async () => {
    let finishLogin!: (value: { access_token: string }) => void
    const login = vi.fn(() => new Promise<{ access_token: string }>((resolve) => { finishLogin = resolve }))
    setup({
      path: '/login',
      api: {
        async bootstrapCsrf() { throw new ApiError(401, 'no session') },
        login,
      },
    })

    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'person@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'valid-password' } })
    const form = screen.getByRole('button', { name: 'Sign in' }).closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)

    expect(login).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: 'Signing in…' }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => finishLogin({ access_token: 'login-access' }))
    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()
  })

  it('renders registration form, validates fields, handles conflicts, and registers without setting a token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ detail: 'Email already registered.' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json(profile, { status: 201 }))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { getToken } = setup({
      path: '/register',
      api: { async bootstrapCsrf() { throw new ApiError(401, 'no session') } },
    })

    const emailInput = await screen.findByLabelText('Email address')
    const passwordInput = screen.getByLabelText('Password')
    const confirmInput = screen.getByLabelText('Confirm password')
    const form = screen.getByRole('button', { name: 'Create account' }).closest('form')!

    fireEvent.change(emailInput, { target: { value: 'person@example.com' } })
    fireEvent.change(passwordInput, { target: { value: 'short' } })
    fireEvent.change(confirmInput, { target: { value: 'mismatch' } })
    fireEvent.submit(form)

    expect(screen.getByText('Use at least 10 characters for your password.')).toBeTruthy()
    expect(screen.getByText('Your passwords do not match.')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.change(passwordInput, { target: { value: 'long-enough-password' } })
    fireEvent.change(confirmInput, { target: { value: 'long-enough-password' } })
    fireEvent.submit(form)

    expect((await screen.findByRole('alert')).textContent).toContain('already exists')

    fireEvent.submit(form)
    expect(await screen.findByText('You’re on your way.')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const requestInit = fetchMock.mock.calls[1][1] as RequestInit
    expect(JSON.parse(requestInit.body as string)).toEqual({
      email: 'person@example.com',
      password: 'long-enough-password',
    })
    expect(getToken()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Continue to sign in' }))
    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
  })

  it('blocks duplicate registration submissions while the request is pending', async () => {
    let resolveFetch!: (response: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    setup({
      path: '/register',
      api: { async bootstrapCsrf() { throw new ApiError(401, 'no session') } },
    })

    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'person@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-password' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'long-enough-password' } })
    const form = screen.getByRole('button', { name: 'Create account' }).closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: 'Creating account…' }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => resolveFetch(Response.json(profile, { status: 201 })))
    expect(await screen.findByText('You’re on your way.')).toBeTruthy()
  })

  it('renders successful logout-all and clears protected content and token', async () => {
    const { calls, getToken } = setup()
    await screen.findByText('Welcome back, person@example.com')

    fireEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeTruthy()
    expect(calls).toContain('logout-all')
    expect(getToken()).toBeNull()
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
  })

  it('remains on recovery screen and preserves token if Check session fails', async () => {
    const logout = vi.fn(async () => { throw new TypeError('response interrupted') })
    const bootstrapCsrf = vi.fn()
      .mockResolvedValueOnce('csrf-proof')
      .mockRejectedValueOnce(new TypeError('still offline'))
    const { getToken } = setup({ api: { logout, bootstrapCsrf } })

    await screen.findByText('Welcome back, person@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByRole('heading', { name: 'Check your session' })

    fireEvent.click(screen.getByRole('button', { name: 'Check session' }))

    expect(await screen.findByRole('heading', { name: 'Check your session' })).toBeTruthy()
    expect(screen.getByText(/could not recheck your session/i)).toBeTruthy()
    expect(getToken()).toBe('memory-access')
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('retries failed startup restoration from landing page on Try again', async () => {
    const bootstrapCsrf = vi.fn()
      .mockRejectedValueOnce(new TypeError('temporary outage'))
      .mockResolvedValueOnce('csrf-proof')
    const { getToken } = setup({ path: '/', api: { bootstrapCsrf } })

    expect(await screen.findByText(/could not restore your saved session/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(getToken()).toBe('memory-access')
    expect(screen.queryByText(/could not restore your saved session/i)).toBeNull()
  })

  it('ignores stale cross-tab logout events after a newer local login and cleans up on unmount', async () => {
    const { coordinator, getToken, unmount } = setup({
      path: '/login',
      api: { async bootstrapCsrf() { throw new ApiError(401, 'no session') } },
    })

    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'person@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'valid-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Welcome back, person@example.com')).toBeTruthy()

    act(() => coordinator.emit({ type: 'logout', occurredAt: 1 }))
    expect(screen.getByText('Welcome back, person@example.com')).toBeTruthy()
    expect(getToken()).toBe('login-access')

    unmount()
    act(() => coordinator.emit({ type: 'logout', occurredAt: Date.now() + 10_000 }))
    expect(getToken()).toBe('login-access')
  })

  it('coordinates concurrent startup refreshes across two rendered tabs and synchronizes logout across tabs', async () => {
    const harness = createSharedBrowserCoordinatorHarness()
    let currentGeneration = 0
    const observedGenerations: number[] = []
    let tab1Token: string | null = null
    let tab2Token: string | null = null

    const makeApi = () => ({
      async bootstrapCsrf() {
        observedGenerations.push(currentGeneration)
        return `proof-${currentGeneration}`
      },
      async refresh(proof: string) {
        if (proof !== `proof-${currentGeneration}`) {
          throw new ApiError(401, 'refresh token reuse')
        }
        currentGeneration += 1
        return { access_token: `access-gen-${currentGeneration}` }
      },
      async getCurrentUser() { return profile },
      async login() { return { access_token: 'login-access' } },
      async logout() {},
      async logoutAll() {},
    })

    const manager1 = new AuthSessionManager(makeApi(), (value) => { tab1Token = value }, harness.createCoordinator())
    const manager2 = new AuthSessionManager(makeApi(), (value) => { tab2Token = value }, harness.createCoordinator())

    window.history.replaceState({}, '', '/account')
    const view1 = render(<AuthProvider manager={manager1}><App /></AuthProvider>)
    const view2 = render(<AuthProvider manager={manager2}><App /></AuthProvider>)

    await waitFor(() => {
      expect(screen.getAllByText('Welcome back, person@example.com')).toHaveLength(2)
    })
    expect(observedGenerations).toEqual([0, 1])
    expect(currentGeneration).toBe(2)
    expect(tab1Token).toBe('access-gen-1')
    expect(tab2Token).toBe('access-gen-2')

    const signOutButtons = screen.getAllByRole('button', { name: 'Sign out' })
    fireEvent.click(signOutButtons[0])

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { name: 'Sign in to your account' })).toHaveLength(2)
    })
    expect(screen.queryByText(/Welcome back, person@example.com/)).toBeNull()
    expect(tab1Token).toBeNull()
    expect(tab2Token).toBeNull()

    view1.unmount()
    view2.unmount()
    expect(harness.channels.size).toBe(0)
  })
})
