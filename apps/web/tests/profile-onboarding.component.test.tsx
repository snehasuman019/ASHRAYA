import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App.tsx'
import { ApiError } from '../src/api/client.ts'
import { AuthProvider } from '../src/auth/AuthContext.tsx'
import { AuthSessionManager } from '../src/auth/AuthSessionManager.ts'
import { CrossTabCoordinationUnavailableError } from '../src/auth/AuthTabCoordinator.ts'
import { ProfileProvider } from '../src/profile/ProfileProvider.tsx'
import { ProfileStore } from '../src/profile/ProfileStore.ts'
import type {
  UserProfilePatchPayload,
  UserProfilePutPayload,
  UserProfileResponse,
} from '../src/profile/types.ts'

const authUser = {
  id: 'user-stage6b',
  email: 'resident@ashraya.in',
  is_active: true,
  is_verified: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function makeProfile(
  overrides: Partial<UserProfileResponse> = {},
): UserProfileResponse {
  return {
    display_name: 'Aarav Mehta',
    age: 24,
    occupation_category: 'working_professional',
    organization_name: 'Bengaluru FinTech',
    role_or_course: 'Product Engineer',
    bio: 'Quiet weekday routine, clean kitchen habits, enjoys weekend coffee.',
    profile_photo_url: null,
    preferred_city: 'Bengaluru',
    preferred_localities: ['Indiranagar', 'Koramangala'],
    budget_min_paise: 1500000,
    budget_max_paise: 2400000,
    preferred_move_in_date: '2026-06-01',
    accommodation_type: 'shared_flat',
    smoking_preference: null,
    drinking_preference: null,
    sleep_schedule: null,
    cleanliness_preference: null,
    food_preference: null,
    work_study_routine: null,
    guests_preference: null,
    pets_preference: null,
    roommate_arrangement: null,
    noise_tolerance: null,
    shared_space_expectations: null,
    additional_preferences: null,
    created_at: '2026-05-01T08:00:00Z',
    updated_at: '2026-05-01T08:00:00Z',
    ...overrides,
  }
}

function createMockCoordinator() {
  const listeners = new Set<
    (event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) => void
  >()
  const broadcasts: unknown[] = []
  return {
    broadcasts,
    withCookieMutationLock: vi.fn(async <T,>(op: () => Promise<T>) => op()),
    subscribe(
      listener: (event: {
        type: 'login' | 'logout' | 'logout-all'
        occurredAt: number
      }) => void,
    ) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    broadcast(event: unknown) {
      broadcasts.push(event)
    },
    emit(event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) {
      listeners.forEach((listener) => listener(event))
    },
  }
}

function setupApp({
  path = '/onboarding',
  strict = false,
  initialProfile = null,
  authOverrides = {},
  profileOverrides = {},
}: {
  path?: string
  strict?: boolean
  initialProfile?: UserProfileResponse | null
  authOverrides?: Record<string, unknown>
  profileOverrides?: {
    getMyProfileOrNull?: () => Promise<UserProfileResponse | null>
    putMyProfile?: (payload: UserProfilePutPayload) => Promise<UserProfileResponse>
    patchMyProfile?: (
      payload: UserProfilePatchPayload,
    ) => Promise<UserProfileResponse>
  }
} = {}) {
  const coordinator = createMockCoordinator()
  let currentProfile: UserProfileResponse | null = initialProfile

  const authApi = {
    async bootstrapCsrf() {
      return 'csrf-token'
    },
    async refresh() {
      return { access_token: 'access-token-stage6b' }
    },
    async getCurrentUser() {
      return authUser
    },
    async login() {
      return { access_token: 'login-token-stage6b' }
    },
    async logout() {},
    async logoutAll() {},
    ...authOverrides,
  }

  const getMyProfileOrNull = vi.fn(
    profileOverrides.getMyProfileOrNull ?? (async () => currentProfile),
  )
  const putMyProfile = vi.fn(
    profileOverrides.putMyProfile ??
      (async (payload: UserProfilePutPayload) => {
        currentProfile = makeProfile({
          ...payload,
          preferred_localities: payload.preferred_localities ?? [],
          created_at: '2026-05-01T09:00:00Z',
          updated_at: '2026-05-01T09:00:00Z',
        })
        return currentProfile
      }),
  )
  const patchMyProfile = vi.fn(
    profileOverrides.patchMyProfile ??
      (async (payload: UserProfilePatchPayload) => {
        const base = currentProfile ?? makeProfile()
        currentProfile = {
          ...base,
          ...payload,
          preferred_localities:
            payload.preferred_localities ?? base.preferred_localities,
          updated_at: '2026-05-01T10:00:00Z',
        }
        return currentProfile
      }),
  )

  const authManager = new AuthSessionManager(
    authApi as never,
    () => undefined,
    coordinator,
  )
  const profileStore = new ProfileStore({
    getMyProfileOrNull,
    putMyProfile,
    patchMyProfile,
  })

  window.history.replaceState({}, '', path)

  const tree = (
    <AuthProvider manager={authManager}>
      <ProfileProvider store={profileStore}>
        <App />
      </ProfileProvider>
    </AuthProvider>
  )

  const rendered = render(strict ? <StrictMode>{tree}</StrictMode> : tree)

  return {
    ...rendered,
    authManager,
    profileStore,
    coordinator,
    profileCalls: {
      getMyProfileOrNull,
      putMyProfile,
      patchMyProfile,
    },
    getCurrentProfile: () => currentProfile,
  }
}

afterEach(() => {
  cleanup()
  window.history.replaceState({}, '', '/')
})

describe('ASHRAYA onboarding wizard and profile management UI', () => {
  it('redirects unauthenticated visitors from /onboarding and /profile to /login', async () => {
    setupApp({
      path: '/onboarding',
      authOverrides: {
        async bootstrapCsrf() {
          throw new ApiError(401, 'Session missing')
        },
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
    expect(screen.queryByRole('heading', { name: 'Basic information' })).toBeNull()

    cleanup()

    setupApp({
      path: '/profile',
      authOverrides: {
        async bootstrapCsrf() {
          throw new ApiError(401, 'Session missing')
        },
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
  })

  it('redirects authenticated users without a profile from /profile to /onboarding and surfaces Start onboarding on /account', async () => {
    setupApp({
      path: '/profile',
      initialProfile: null,
      strict: true,
    })

    expect(
      await screen.findByRole('heading', { name: 'Basic information' }),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/onboarding')

    cleanup()

    setupApp({
      path: '/account',
      initialProfile: null,
    })

    expect(
      await screen.findByRole('button', { name: 'Start onboarding' }),
    ).toBeTruthy()
  })

  it('validates basics and location fields, preserves state across Back, adds/removes localities, creates profile once via PUT, and blocks duplicate submit', async () => {
    let resolvePut!: (value: UserProfileResponse) => void
    const createdProfile = makeProfile({
      display_name: 'Neha Kulkarni',
      age: 25,
      occupation_category: 'working_professional',
      preferred_city: 'Pune',
      preferred_localities: ['Kothrud'],
      budget_min_paise: 1200000,
      budget_max_paise: 1800000,
    })

    const putSpy = vi.fn(
      () =>
        new Promise<UserProfileResponse>((resolve) => {
          resolvePut = resolve
        }),
    )

    const { profileCalls } = setupApp({
      path: '/onboarding',
      initialProfile: null,
      profileOverrides: {
        putMyProfile: putSpy,
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Basic information' }),
    ).toBeTruthy()

    // Submit empty Step 1 -> display_name error
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(
      await screen.findByText('Display name must be between 2 and 80 characters.'),
    ).toBeTruthy()

    // Invalid age & non-HTTPS photo URL rejected
    fireEvent.change(screen.getByLabelText(/Display name/i), {
      target: { value: 'Neha Kulkarni' },
    })
    fireEvent.change(screen.getByLabelText(/Age/i), {
      target: { value: '16' },
    })
    fireEvent.change(screen.getByLabelText(/Profile photo URL/i), {
      target: { value: 'http://example.com/photo.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(
      await screen.findByText('Age must be between 18 and 100.'),
    ).toBeTruthy()
    expect(
      screen.getByText('Photo URL must be a valid public HTTPS URL.'),
    ).toBeTruthy()

    // Fix Step 1 inputs and advance to Step 2
    fireEvent.change(screen.getByLabelText(/Age/i), { target: { value: '25' } })
    fireEvent.change(screen.getByLabelText(/Profile photo URL/i), {
      target: { value: 'https://cdn.ashraya.in/neha.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Working professional/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(
      await screen.findByRole('heading', { name: 'Location & budget' }),
    ).toBeTruthy()

    // Step 2 invalid city & min > max budget validation
    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }))
    expect(
      await screen.findByText('Preferred city must be between 2 and 100 characters.'),
    ).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/Preferred city/i), {
      target: { value: 'Pune' },
    })
    fireEvent.change(screen.getByLabelText(/Minimum monthly budget/i), {
      target: { value: '22000' },
    })
    fireEvent.change(screen.getByLabelText(/Maximum monthly budget/i), {
      target: { value: '15000' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }))
    expect(
      await screen.findByText('Maximum budget must be at least minimum budget.'),
    ).toBeTruthy()

    // Navigate Back -> preserves Step 1 values
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(
      (screen.getByLabelText(/Display name/i) as HTMLInputElement).value,
    ).toBe('Neha Kulkarni')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // Add two localities, remove one, set valid budget
    const localityInput = screen.getByLabelText(/Preferred localities/i)
    fireEvent.change(localityInput, { target: { value: 'Baner' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add area' }))
    fireEvent.change(localityInput, { target: { value: 'Kothrud' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add area' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Baner' }))

    expect(screen.queryByText('Baner')).toBeNull()
    expect(screen.getByText('Kothrud')).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/Minimum monthly budget/i), {
      target: { value: '12000' },
    })
    fireEvent.change(screen.getByLabelText(/Maximum monthly budget/i), {
      target: { value: '18000' },
    })

    // Trigger submit twice while pending -> PUT runs once & button disables
    const submitButton = screen.getByRole('button', { name: 'Save & continue' })
    fireEvent.click(submitButton)
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledTimes(1)
    })
    const savingButtons = screen.getAllByRole('button', {
      name: 'Saving…',
    }) as HTMLButtonElement[]
    expect(savingButtons.length).toBeGreaterThanOrEqual(1)
    savingButtons.forEach((btn) => expect(btn.disabled).toBe(true))
    fireEvent.click(submitButton)
    expect(putSpy).toHaveBeenCalledTimes(1)

    const [sentPayload] = profileCalls.putMyProfile.mock.calls[0]
    expect(sentPayload).toEqual({
      display_name: 'Neha Kulkarni',
      age: 25,
      occupation_category: 'working_professional',
      organization_name: null,
      role_or_course: null,
      bio: null,
      profile_photo_url: 'https://cdn.ashraya.in/neha.jpg',
      preferred_city: 'Pune',
      preferred_localities: ['Kothrud'],
      budget_min_paise: 1200000,
      budget_max_paise: 1800000,
      preferred_move_in_date: null,
      accommodation_type: null,
      smoking_preference: null,
      drinking_preference: null,
      sleep_schedule: null,
      cleanliness_preference: null,
      food_preference: null,
      work_study_routine: null,
      guests_preference: null,
      pets_preference: null,
      roommate_arrangement: null,
      shared_space_expectations: null,
      noise_tolerance: null,
      additional_preferences: null,
    })
    expect(Object.values(sentPayload)).not.toContain(undefined)

    await act(async () => {
      resolvePut(createdProfile)
    })

    expect(
      await screen.findByRole('heading', { name: 'Lifestyle' }),
    ).toBeTruthy()
  })

  it('supports Skip step on Step 3 and completes Step 4 via PATCH then navigates to /profile', async () => {
    const existing = makeProfile()
    const { profileCalls } = setupApp({
      path: '/onboarding?step=lifestyle',
      initialProfile: existing,
    })

    expect(
      await screen.findByRole('heading', { name: 'Lifestyle' }),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Skip step' }))

    expect(
      await screen.findByRole('heading', { name: 'Roommate expectations' }),
    ).toBeTruthy()
    expect(profileCalls.patchMyProfile).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '1 roommate' }))
    fireEvent.click(screen.getByRole('button', { name: 'Moderate' }))
    fireEvent.change(screen.getByLabelText(/Shared-space expectations/i), {
      target: { value: 'Split cleaning supplies monthly.' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Complete profile' }))

    await waitFor(() => {
      expect(profileCalls.patchMyProfile).toHaveBeenCalledTimes(1)
    })

    expect(profileCalls.patchMyProfile.mock.calls[0][0]).toEqual({
      roommate_arrangement: 'single_roommate',
      noise_tolerance: 'moderate',
      shared_space_expectations: 'Split cleaning supplies monthly.',
      additional_preferences: null,
    })

    expect(
      await screen.findByRole('heading', { name: 'Aarav Mehta' }),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/profile')
  })

  it('renders /profile completion indicator and updates an individual section with PATCH', async () => {
    const { profileCalls } = setupApp({
      path: '/profile',
      initialProfile: makeProfile(),
    })

    expect(
      await screen.findByRole('heading', { name: 'Aarav Mehta' }),
    ).toBeTruthy()
    expect(screen.getByText('50%')).toBeTruthy()
    expect(screen.getByText('2 of 4 sections completed')).toBeTruthy()
    expect(screen.getByText(/Looking in Bengaluru/)).toBeTruthy()

    fireEvent.click(
      screen.getByRole('button', { name: 'Edit location & budget' }),
    )
    fireEvent.change(screen.getByLabelText(/Preferred city/i), {
      target: { value: 'Hyderabad' },
    })
    fireEvent.change(screen.getByLabelText(/Minimum monthly budget/i), {
      target: { value: '14000' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(profileCalls.patchMyProfile).toHaveBeenCalledTimes(1)
    })

    expect(profileCalls.patchMyProfile.mock.calls[0][0]).toEqual({
      preferred_city: 'Hyderabad',
      preferred_localities: ['Indiranagar', 'Koramangala'],
      budget_min_paise: 1400000,
      budget_max_paise: 2400000,
      preferred_move_in_date: '2026-06-01',
      accommodation_type: 'shared_flat',
    })

    expect(await screen.findByText(/Looking in Hyderabad/)).toBeTruthy()
    expect(screen.getByText('Profile updated.')).toBeTruthy()

    // Cancel discards dirty inline input without issuing PATCH
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit expectations' }),
    )
    fireEvent.change(screen.getByLabelText(/Shared-space expectations/i), {
      target: { value: 'Temporary edit' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(profileCalls.patchMyProfile).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Temporary edit')).toBeNull()
  })

  it('handles 401 session expiry and 422 API failures safely without exposing raw error bodies', async () => {
    setupApp({
      path: '/profile',
      initialProfile: makeProfile(),
      profileOverrides: {
        patchMyProfile: async () => {
          throw new ApiError(422, 'raw pydantic detail: budget_min_paise internal trace')
        },
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Aarav Mehta' }),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Edit lifestyle' }))
    fireEvent.click(screen.getByRole('button', { name: 'Non-smoker' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(
      await screen.findByText(
        'Some profile details need attention. Review the highlighted fields and try again.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/raw pydantic detail/i)).toBeNull()

    cleanup()

    setupApp({
      path: '/onboarding?step=lifestyle',
      initialProfile: makeProfile(),
      profileOverrides: {
        patchMyProfile: async () => {
          throw new ApiError(401, 'Unauthorized')
        },
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Lifestyle' }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(
      await screen.findByText(
        'Your session has expired. Recheck your session or sign in again.',
      ),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Recheck session' })).toBeTruthy()
  })

  it('restores onboarding step and saved profile after browser refresh simulation', async () => {
    const partiallyCompleted = makeProfile({
      smoking_preference: null,
      roommate_arrangement: null,
    })

    setupApp({
      path: '/onboarding',
      initialProfile: partiallyCompleted,
    })

    expect(
      await screen.findByRole('heading', { name: 'Lifestyle' }),
    ).toBeTruthy()
    expect(window.location.search).toBe('?step=lifestyle')

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(
      (screen.getByLabelText(/Preferred city/i) as HTMLInputElement).value,
    ).toBe('Bengaluru')

    cleanup()

    const completed = makeProfile({
      smoking_preference: 'non_smoker',
      drinking_preference: 'non_drinker',
      sleep_schedule: 'early_bird',
      cleanliness_preference: 'very_tidy',
      food_preference: 'vegetarian',
      work_study_routine: 'hybrid',
      guests_preference: 'occasional',
      pets_preference: 'no_pets',
      roommate_arrangement: 'quiet_independent',
      noise_tolerance: 'low',
    })

    setupApp({
      path: '/profile',
      initialProfile: completed,
    })

    expect(
      await screen.findByRole('heading', { name: 'Aarav Mehta' }),
    ).toBeTruthy()
    expect(screen.getByText('100%')).toBeTruthy()
    expect(screen.getByText('4 of 4 sections completed')).toBeTruthy()
  })

  it('resets ProfileStore immediately on logout and cross-tab logout events', async () => {
    const firstRender = setupApp({
      path: '/profile',
      initialProfile: makeProfile(),
    })

    expect(
      await screen.findByRole('heading', { name: 'Aarav Mehta' }),
    ).toBeTruthy()
    expect(firstRender.profileStore.getSnapshot().status).toBe('loaded')

    await act(async () => {
      firstRender.coordinator.emit({
        type: 'logout-all',
        occurredAt: Date.now() + 50,
      })
    })

    await waitFor(() => {
      expect(firstRender.profileStore.getSnapshot()).toEqual({
        status: 'idle',
        profile: null,
        error: null,
        isSaving: false,
        authExpired: false,
      })
    })
    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeTruthy()
  })

  it('triggers CSRF + refresh on Recheck session after 401 and handles recovery, revocation, and transient network errors', async () => {
    let csrfCalls = 0
    let refreshCalls = 0
    let profileCalls = 0
    let refreshMode: 'ok' | 'network' | 'forbidden' | 'revoked' = 'ok'

    setupApp({
      path: '/profile',
      authOverrides: {
        async bootstrapCsrf() {
          csrfCalls += 1
          return `csrf-${csrfCalls}`
        },
        async refresh() {
          refreshCalls += 1
          if (refreshCalls > 1) {
            if (refreshMode === 'network') throw new TypeError('network down')
            if (refreshMode === 'forbidden') throw new ApiError(403, 'CSRF validation failed.')
            if (refreshMode === 'revoked') throw new ApiError(401, 'revoked')
          }
          return { access_token: `access-${refreshCalls}` }
        },
      },
      profileOverrides: {
        getMyProfileOrNull: async () => {
          profileCalls += 1
          if (profileCalls === 1) throw new ApiError(401, 'token expired')
          return makeProfile({ display_name: 'Recovered Resident' })
        },
      },
    })

    expect(
      await screen.findByText(
        'Your session has expired. Recheck your session or sign in again.',
      ),
    ).toBeTruthy()

    const beforeRefreshCalls = refreshCalls

    // 1. Transient network failure keeps user on /profile with safe notice
    refreshMode = 'network'
    fireEvent.click(screen.getByRole('button', { name: 'Recheck session' }))
    expect(
      await screen.findByText(
        'We could not recheck your session right now. Check your connection and try again.',
      ),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/profile')
    expect(refreshCalls).toBe(beforeRefreshCalls + 1)

    // 2. 403 CSRF/origin rejection does not falsely log out the user
    refreshMode = 'forbidden'
    fireEvent.click(screen.getByRole('button', { name: 'Recheck session' }))
    expect(
      await screen.findByText(
        'Session revalidation was rejected by the server. Please try again or sign in again.',
      ),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/profile')
    expect(refreshCalls).toBe(beforeRefreshCalls + 2)

    // 3. Successful revalidation reloads profile automatically
    refreshMode = 'ok'
    fireEvent.click(screen.getByRole('button', { name: 'Recheck session' }))
    expect(
      await screen.findByRole('heading', { name: 'Recovered Resident' }),
    ).toBeTruthy()
    expect(refreshCalls).toBe(beforeRefreshCalls + 3)

    cleanup()

    // 3. Revoked session on save 401 recheck navigates to /login
    let secondRefreshCount = 0
    setupApp({
      path: '/onboarding?step=lifestyle',
      initialProfile: makeProfile(),
      authOverrides: {
        async refresh() {
          secondRefreshCount += 1
          if (secondRefreshCount > 1) throw new ApiError(401, 'revoked')
          return { access_token: 'initial' }
        },
      },
      profileOverrides: {
        patchMyProfile: async () => {
          throw new ApiError(401, 'expired')
        },
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Lifestyle' }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const recheckBtn = await screen.findByRole('button', {
      name: 'Recheck session',
    })
    fireEvent.click(recheckBtn)

    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
  })

  it('recovers cleanly after a failed PATCH, validates impossible calendar dates, and surfaces sign-out errors', async () => {
    let patchAttempts = 0
    const { profileCalls } = setupApp({
      path: '/profile',
      initialProfile: makeProfile(),
      authOverrides: {
        async logout() {
          throw new CrossTabCoordinationUnavailableError('lock unavailable')
        },
      },
      profileOverrides: {
        patchMyProfile: async (payload: UserProfilePatchPayload) => {
          patchAttempts += 1
          if (patchAttempts === 1) {
            throw new ApiError(422, 'server rejected first attempt')
          }
          return makeProfile({
            ...payload,
            preferred_city: payload.preferred_city ?? 'Bengaluru',
          })
        },
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Aarav Mehta' }),
    ).toBeTruthy()

    // Impossible date rejected inline without hitting PATCH (simulate fallback text input so jsdom doesn't sanitize)
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit location & budget' }),
    )
    const moveInInput = screen.getByLabelText(
      /Preferred move-in date/i,
    ) as HTMLInputElement
    moveInInput.type = 'text'
    fireEvent.change(moveInInput, {
      target: { value: '2026-02-30' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await screen.findByText('Enter a valid move-in date.'),
    ).toBeTruthy()
    expect(profileCalls.patchMyProfile).not.toHaveBeenCalled()

    // Valid date -> first PATCH fails 422 -> inline form stays open -> second PATCH succeeds
    fireEvent.change(moveInInput, {
      target: { value: '2026-06-15' },
    })
    fireEvent.change(screen.getByLabelText(/Preferred city/i), {
      target: { value: 'Chennai' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await screen.findByText(
        'Some profile details need attention. Review the highlighted fields and try again.',
      ),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/Looking in Chennai/)).toBeTruthy()
    expect(screen.getByText('Profile updated.')).toBeTruthy()

    // Logout error surfaces safely without silently failing
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(
      await screen.findByText(
        'We could not confirm sign-out. Your session may still be active. Please try again.',
      ),
    ).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: 'Sign out' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
  })

  it('falls back to initials on broken avatar and reloads when photo URL changes', async () => {
    const initialWithPhoto = makeProfile({
      profile_photo_url: 'https://cdn.ashraya.in/broken.jpg',
    })

    setupApp({
      path: '/profile',
      initialProfile: initialWithPhoto,
    })

    const initialImg = (await screen.findByAltText(
      'Aarav Mehta avatar',
    )) as HTMLImageElement
    expect(initialImg.getAttribute('referrerpolicy')).toBe('no-referrer')

    fireEvent.error(initialImg)
    expect(screen.queryByAltText('Aarav Mehta avatar')).toBeNull()
    expect(screen.getByText('A')).toBeTruthy()
    expect(screen.queryByText(/resident@ashraya\.in/i)).toBeNull()

    // Changing photo URL permits fresh image load
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit personal information' }),
    )
    fireEvent.change(screen.getByLabelText(/Profile photo URL/i), {
      target: { value: 'https://cdn.ashraya.in/new-avatar.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    const reloadedImg = (await screen.findByAltText(
      'Aarav Mehta avatar',
    )) as HTMLImageElement
    expect(reloadedImg.getAttribute('src')).toBe(
      'https://cdn.ashraya.in/new-avatar.jpg',
    )
  })

  it('preserves unsaved onboarding drafts across step switches and PATCH saves until Discard changes is clicked', async () => {
    let saveTick = 0
    setupApp({
      path: '/onboarding?step=basics',
      initialProfile: makeProfile(),
      profileOverrides: {
        patchMyProfile: async (payload: UserProfilePatchPayload) => {
          saveTick += 1
          return makeProfile({
            ...payload,
            updated_at: `2026-05-02T10:00:0${saveTick}Z`,
          })
        },
      },
    })

    const nameInput = (await screen.findByLabelText(
      /Display name/i,
    )) as HTMLInputElement
    fireEvent.change(nameInput, { target: { value: 'Unsaved Draft Name' } })

    // Switch to Step 2 via pill without saving Step 1
    fireEvent.click(screen.getByRole('button', { name: /Step 2/i }))
    fireEvent.change(screen.getByLabelText(/Preferred city/i), {
      target: { value: 'Kochi' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Changes saved.')).toBeTruthy()

    // Switch back to Step 1 -> unsaved Step 1 draft survived Step 2 PATCH & updated_at change
    fireEvent.click(screen.getByRole('button', { name: /Step 1/i }))
    expect(
      (screen.getByLabelText(/Display name/i) as HTMLInputElement).value,
    ).toBe('Unsaved Draft Name')

    // Explicit discard restores saved server value
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(
      (screen.getByLabelText(/Display name/i) as HTMLInputElement).value,
    ).toBe('Aarav Mehta')
    expect(screen.getByText('Unsaved changes discarded.')).toBeTruthy()
  })

  it('renders long unbroken profile strings and locality chips cleanly on /profile and /onboarding', async () => {
    const longName = 'A'.repeat(80)
    const longCity = 'C'.repeat(100)
    const longOrg = 'O'.repeat(160)
    const longBio = 'B'.repeat(240)
    const longLocality = 'L'.repeat(100)

    setupApp({
      path: '/profile',
      initialProfile: makeProfile({
        display_name: longName,
        preferred_city: longCity,
        organization_name: longOrg,
        bio: longBio,
        preferred_localities: [longLocality],
      }),
    })

    expect(
      await screen.findByRole('heading', { name: longName }),
    ).toBeTruthy()
    expect(screen.getByText(new RegExp(`Looking in ${longCity}`))).toBeTruthy()
    expect(screen.getByText(longOrg)).toBeTruthy()
    expect(screen.getByText(longBio)).toBeTruthy()
    expect(screen.getByText(longLocality)).toBeTruthy()

    cleanup()

    setupApp({
      path: '/onboarding?step=location',
      initialProfile: makeProfile({
        preferred_city: longCity,
        preferred_localities: [longLocality],
      }),
    })

    expect(await screen.findByText(longLocality)).toBeTruthy()
    expect(
      screen.getByRole('button', { name: `Remove ${longLocality}` }),
    ).toBeTruthy()
  })
})
