import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { API_BASE_URL, ApiError } from '../src/api/client.ts'
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from '../src/auth/accessTokenStore.ts'
import { AuthSessionManager } from '../src/auth/AuthSessionManager.ts'
import {
  getNextOnboardingStep,
  getPreviousOnboardingStep,
  resolveProtectedProfileState,
} from '../src/profile/onboardingNavigation.ts'
import { profileApi } from '../src/profile/profileApi.ts'
import { ProfileStore } from '../src/profile/ProfileStore.ts'
import {
  computeProfileCompletion,
  formatMonthlyBudgetInr,
  getProfileErrorMessage,
  normalizeLocalities,
  paiseToRupeesInput,
  rupeesToPaise,
  validateBudgetPatchMerge,
  validateProfilePhotoUrl,
  validateProfilePutPayload,
} from '../src/profile/profileValidation.ts'

const originalFetch = globalThis.fetch

const sampleProfile = {
  id: '8c8d7b1e-3a41-4a92-9b1f-9a21b4f3e012',
  display_name: 'Aarav Mehta',
  bio: 'Software engineer moving to Bengaluru.',
  profile_photo_url: 'https://cdn.example.com/avatars/aarav.jpg',
  age: 25,
  occupation_category: 'working_professional',
  organization_name: 'Acme Systems',
  role_or_course: 'Backend Engineer',
  preferred_city: 'Bengaluru',
  preferred_localities: ['Indiranagar', 'Koramangala'],
  budget_min_paise: 1_500_000,
  budget_max_paise: 2_200_000,
  preferred_move_in_date: '2027-01-15',
  accommodation_type: 'shared_flat',
  smoking_preference: 'non_smoker',
  drinking_preference: 'social_drinker',
  sleep_schedule: 'early_bird',
  cleanliness_preference: 'very_tidy',
  food_preference: 'vegetarian',
  work_study_routine: 'hybrid',
  guests_preference: 'occasional_guests',
  pets_preference: 'pet_friendly',
  roommate_arrangement: 'single_roommate',
  shared_space_expectations: 'Keep kitchen clean.',
  noise_tolerance: 'quiet',
  additional_preferences: 'Near metro.',
  created_at: '2027-01-01T10:00:00Z',
  updated_at: '2027-01-01T10:00:00Z',
}

afterEach(() => {
  globalThis.fetch = originalFetch
  clearAccessToken()
})

test('profileApi.getMyProfile sends bearer token and credentials', async () => {
  setAccessToken('profile-access-token')
  let captured
  globalThis.fetch = async (input, init) => {
    captured = { input, init }
    return Response.json(sampleProfile)
  }

  const profile = await profileApi.getMyProfile()

  assert.equal(profile.display_name, 'Aarav Mehta')
  assert.equal(captured.input, `${API_BASE_URL}/profiles/me`)
  assert.equal(captured.init.method, 'GET')
  assert.equal(captured.init.credentials, 'include')
  assert.equal(
    captured.init.headers.get('Authorization'),
    'Bearer profile-access-token',
  )
})

test('profileApi.getMyProfileOrNull returns null on 404 and rethrows other errors', async () => {
  setAccessToken('profile-access-token')
  globalThis.fetch = async () =>
    Response.json({ detail: 'Profile not found.' }, { status: 404 })

  const missing = await profileApi.getMyProfileOrNull()
  assert.equal(missing, null)

  globalThis.fetch = async () =>
    Response.json({ detail: 'Invalid or expired authentication token.' }, { status: 401 })

  await assert.rejects(profileApi.getMyProfileOrNull(), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 401)
    return true
  })
})

test('profileApi.putMyProfile sends full JSON replacement with credentials and bearer auth', async () => {
  setAccessToken('put-access-token')
  let captured
  globalThis.fetch = async (input, init) => {
    captured = { input, init }
    return Response.json(sampleProfile, { status: 201 })
  }

  const payload = {
    display_name: 'Aarav Mehta',
    occupation_category: 'working_professional',
    preferred_city: 'Bengaluru',
    budget_min_paise: 1_500_000,
    budget_max_paise: 2_200_000,
  }
  const saved = await profileApi.putMyProfile(payload)

  assert.equal(saved.id, sampleProfile.id)
  assert.equal(captured.input, `${API_BASE_URL}/profiles/me`)
  assert.equal(captured.init.method, 'PUT')
  assert.equal(captured.init.credentials, 'include')
  assert.equal(captured.init.headers.get('Authorization'), 'Bearer put-access-token')
  assert.equal(captured.init.headers.get('Content-Type'), 'application/json')
  assert.deepEqual(JSON.parse(captured.init.body), payload)
})

test('profileApi.patchMyProfile sends only provided fields including explicit nulls', async () => {
  setAccessToken('patch-access-token')
  let captured
  globalThis.fetch = async (input, init) => {
    captured = { input, init }
    return Response.json({ ...sampleProfile, bio: null, preferred_city: 'Pune' })
  }

  const updated = await profileApi.patchMyProfile({
    preferred_city: 'Pune',
    bio: null,
  })

  assert.equal(updated.preferred_city, 'Pune')
  assert.equal(updated.bio, null)
  assert.equal(captured.input, `${API_BASE_URL}/profiles/me`)
  assert.equal(captured.init.method, 'PATCH')
  assert.equal(captured.init.credentials, 'include')
  assert.equal(captured.init.headers.get('Authorization'), 'Bearer patch-access-token')
  assert.deepEqual(JSON.parse(captured.init.body), {
    preferred_city: 'Pune',
    bio: null,
  })
})

test('profile error mapping never exposes raw validation payloads', async () => {
  globalThis.fetch = async () =>
    Response.json(
      { detail: [{ msg: 'bad field', input: 'private-input' }] },
      { status: 422 },
    )

  await assert.rejects(
    profileApi.putMyProfile({
      display_name: 'Aarav',
      occupation_category: 'student',
      preferred_city: 'Pune',
    }),
    (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.detail, undefined)
      assert.match(getProfileErrorMessage(error, 'save'), /need attention/i)
      return true
    },
  )

  assert.match(
    getProfileErrorMessage(new ApiError(401, 'expired'), 'load'),
    /session has expired/i,
  )
  assert.match(
    getProfileErrorMessage(new TypeError('network down'), 'load'),
    /could not reach ASHRAYA/i,
  )
})

test('currency, locality, URL, and profile payload validation match backend constraints', () => {
  assert.equal(rupeesToPaise('15000'), 1_500_000)
  assert.equal(rupeesToPaise('15000.50'), 1_500_050)
  assert.equal(Number.isNaN(rupeesToPaise('15000.555')), true)
  assert.equal(paiseToRupeesInput(1_500_000), '15000')
  assert.match(formatMonthlyBudgetInr(1_500_000), /15,000/)

  assert.equal(validateProfilePhotoUrl('http://cdn.example.com/a.jpg').error !== undefined, true)
  assert.equal(validateProfilePhotoUrl('https://127.0.0.1/a.jpg').error !== undefined, true)
  assert.equal(validateProfilePhotoUrl('https://8.8.8.8/a.jpg').error !== undefined, true)
  assert.equal(
    validateProfilePhotoUrl('https://[2001:4860:4860::8888]/a.jpg').error !== undefined,
    true,
  )
  assert.equal(validateProfilePhotoUrl('https://localhost/a.jpg').error !== undefined, true)
  assert.equal(
    validateProfilePhotoUrl('https://cdn.example.com/a.jpg').value,
    'https://cdn.example.com/a.jpg',
  )

  const localities = normalizeLocalities([' Indiranagar ', 'Koramangala', 'indiranagar'])
  assert.deepEqual(localities.value, ['Indiranagar', 'Koramangala'])
  assert.equal(
    normalizeLocalities(Array.from({ length: 11 }, (_, i) => `Area ${i}`)).error !== undefined,
    true,
  )

  const invalidPut = validateProfilePutPayload({
    display_name: 'A',
    occupation_category: 'student',
    preferred_city: 'Bengaluru',
    budget_min_paise: 2_000_000,
    budget_max_paise: 1_000_000,
  })
  assert.equal(invalidPut.payload, null)
  assert.ok(invalidPut.errors.display_name)
  assert.ok(invalidPut.errors.budget_max_paise)

  const mergedPatchErrors = validateBudgetPatchMerge(
    { budget_max_paise: 1_200_000 },
    sampleProfile,
  )
  assert.ok(mergedPatchErrors.budget_max_paise)

  // Impossible calendar dates must be rejected while valid leap dates pass.
  for (const invalidDate of ['2026-02-30', '2026-04-31', '2026-02-29']) {
    const res = validateProfilePutPayload({
      display_name: 'Aarav Mehta',
      occupation_category: 'working_professional',
      preferred_city: 'Bengaluru',
      preferred_move_in_date: invalidDate,
    })
    assert.equal(res.payload, null)
    assert.ok(res.errors.preferred_move_in_date)
  }

  const leapDate = validateProfilePutPayload({
    display_name: 'Aarav Mehta',
    occupation_category: 'working_professional',
    preferred_city: 'Bengaluru',
    preferred_move_in_date: '2024-02-29',
  })
  assert.equal(leapDate.payload?.preferred_move_in_date, '2024-02-29')
})

test('computeProfileCompletion and onboarding navigation reflect sections cleanly', () => {
  const emptyCompletion = computeProfileCompletion(null)
  assert.equal(emptyCompletion.percent, 0)
  assert.equal(emptyCompletion.hasRequiredCore, false)

  const fullCompletion = computeProfileCompletion(sampleProfile)
  assert.equal(fullCompletion.percent, 100)
  assert.equal(fullCompletion.hasRequiredCore, true)

  assert.equal(getPreviousOnboardingStep('basics'), null)
  assert.equal(getNextOnboardingStep('basics'), 'location')
  assert.equal(getNextOnboardingStep('expectations'), null)
  assert.deepEqual(resolveProtectedProfileState('unauthenticated', 'idle'), {
    kind: 'auth-guard',
    authStatus: 'unauthenticated',
  })
  assert.deepEqual(resolveProtectedProfileState('authenticated', 'missing'), {
    kind: 'onboarding',
  })
  assert.deepEqual(resolveProtectedProfileState('authenticated', 'loaded'), {
    kind: 'profile',
  })
})

test('ProfileStore deduplicates loads, surfaces 401 expiry, and discards stale data after reset', async () => {
  let resolveLoad
  let loadCalls = 0
  const store = new ProfileStore({
    getMyProfileOrNull() {
      loadCalls += 1
      return new Promise((resolve) => {
        resolveLoad = resolve
      })
    },
    async putMyProfile() {
      return sampleProfile
    },
    async patchMyProfile() {
      return sampleProfile
    },
  })

  const first = store.load()
  const second = store.load()
  assert.equal(loadCalls, 1)

  store.reset()
  resolveLoad(sampleProfile)
  await Promise.all([first, second])

  assert.equal(store.getSnapshot().status, 'idle')
  assert.equal(store.getSnapshot().profile, null)

  const authFailStore = new ProfileStore({
    async getMyProfileOrNull() {
      throw new ApiError(401, 'expired')
    },
    async putMyProfile() {
      return sampleProfile
    },
    async patchMyProfile() {
      return sampleProfile
    },
  })
  await authFailStore.load()
  assert.equal(authFailStore.getSnapshot().status, 'error')
  assert.equal(authFailStore.getSnapshot().authExpired, true)
})

test('ProfileStore rejects delayed load results and errors after a newer PUT or PATCH save', async () => {
  let resolveDelayedLoad
  const putSaved = { ...sampleProfile, display_name: 'PUT Winner' }
  const storeAfterPut = new ProfileStore({
    getMyProfileOrNull() {
      return new Promise((resolve) => {
        resolveDelayedLoad = resolve
      })
    },
    async putMyProfile() {
      return putSaved
    },
    async patchMyProfile() {
      return putSaved
    },
  })

  const staleLoad = storeAfterPut.load()
  await storeAfterPut.replaceProfile({
    display_name: 'PUT Winner',
    occupation_category: 'working_professional',
    preferred_city: 'Bengaluru',
  })
  assert.equal(storeAfterPut.getSnapshot().status, 'loaded')
  assert.equal(storeAfterPut.getSnapshot().profile?.display_name, 'PUT Winner')

  resolveDelayedLoad({ ...sampleProfile, display_name: 'Stale Read' })
  await staleLoad
  assert.equal(storeAfterPut.getSnapshot().status, 'loaded')
  assert.equal(storeAfterPut.getSnapshot().profile?.display_name, 'PUT Winner')

  let rejectDelayedLoad
  const patchSaved = { ...sampleProfile, preferred_city: 'PATCH Winner' }
  const storeAfterPatch = new ProfileStore({
    getMyProfileOrNull() {
      return new Promise((_, reject) => {
        rejectDelayedLoad = reject
      })
    },
    async putMyProfile() {
      return sampleProfile
    },
    async patchMyProfile() {
      return patchSaved
    },
  })

  const staleForceLoad = storeAfterPatch.load({ force: true })
  await storeAfterPatch.updateProfile({ preferred_city: 'PATCH Winner' })
  rejectDelayedLoad(new Error('late load failure'))
  await staleForceLoad

  assert.equal(storeAfterPatch.getSnapshot().status, 'loaded')
  assert.equal(storeAfterPatch.getSnapshot().error, null)
  assert.equal(storeAfterPatch.getSnapshot().profile?.preferred_city, 'PATCH Winner')
})

test('AuthSessionManager.revalidateSession serializes cross-tab mutations and separates network errors from 401 expiry', async () => {
  let activeMutations = 0
  let maxConcurrentMutations = 0
  let lockTail = Promise.resolve()

  const createSerialCoordinator = () => ({
    async withCookieMutationLock(operation) {
      const next = lockTail.then(async () => {
        activeMutations += 1
        maxConcurrentMutations = Math.max(maxConcurrentMutations, activeMutations)
        try {
          return await operation()
        } finally {
          activeMutations -= 1
        }
      })
      lockTail = next.then(() => undefined, () => undefined)
      return next
    },
    subscribe() {
      return () => {}
    },
    broadcast() {},
  })

  const user = {
    id: 'user-reval',
    email: 'reval@example.com',
    is_active: true,
    is_verified: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }

  let refreshSeq = 0
  const makeApi = () => ({
    async bootstrapCsrf() {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return 'csrf-next'
    },
    async refresh() {
      refreshSeq += 1
      await new Promise((resolve) => setTimeout(resolve, 10))
      return { access_token: `fresh-token-${refreshSeq}` }
    },
    async getCurrentUser() {
      return user
    },
    async login() {
      return { access_token: 'login-token' }
    },
    async logout() {},
    async logoutAll() {},
  })

  const tabA = new AuthSessionManager(makeApi(), setAccessToken, createSerialCoordinator())
  const tabB = new AuthSessionManager(makeApi(), setAccessToken, createSerialCoordinator())
  await tabA.restore()
  await tabB.restore()

  const beforeSeq = refreshSeq
  const [snapA1, snapA2, snapB] = await Promise.all([
    tabA.revalidateSession(),
    tabA.revalidateSession(),
    tabB.revalidateSession(),
  ])
  assert.equal(maxConcurrentMutations, 1)
  assert.equal(refreshSeq - beforeSeq, 2) // 1 deduplicated in tabA + 1 serialized in tabB
  assert.equal(snapA1.status, 'authenticated')
  assert.equal(snapA2.status, 'authenticated')
  assert.equal(snapB.status, 'authenticated')

  // Transient network failure does not falsely log out an authenticated session
  const netFailManager = new AuthSessionManager(
    {
      ...makeApi(),
      async refresh() {
        throw new TypeError('offline')
      },
    },
    (tok) => (tok ? setAccessToken(tok) : clearAccessToken()),
    createSerialCoordinator(),
  )
  await netFailManager.login({ email: 'a@b.com', password: 'secret-password' })
  const netSnapshot = await netFailManager.revalidateSession()
  assert.equal(netSnapshot.status, 'authenticated')
  assert.match(netSnapshot.notice ?? '', /could not recheck your session/i)
  assert.equal(getAccessToken(), null)

  // Definitive 401 on refresh transitions cleanly to unauthenticated
  const expiredManager = new AuthSessionManager(
    {
      ...makeApi(),
      async refresh() {
        throw new ApiError(401, 'revoked')
      },
    },
    (tok) => (tok ? setAccessToken(tok) : clearAccessToken()),
    createSerialCoordinator(),
  )
  await expiredManager.login({ email: 'a@b.com', password: 'secret-password' })
  const expiredSnapshot = await expiredManager.revalidateSession()
  assert.equal(expiredSnapshot.status, 'unauthenticated')
  assert.equal(expiredSnapshot.user, null)
  assert.equal(getAccessToken(), null)
})

test('AuthSessionManager.revalidateSession does not treat 403 from CSRF, refresh, or /users/me as expired session', async () => {
  const user = {
    id: 'user-403',
    email: 'user403@example.com',
    is_active: true,
    is_verified: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const coordinator = {
    async withCookieMutationLock(operation) {
      return operation()
    },
    subscribe() {
      return () => {}
    },
    broadcast() {},
  }
  const baseApi = {
    async bootstrapCsrf() {
      return 'csrf-403-test'
    },
    async refresh() {
      return { access_token: 'fresh-403-test-token' }
    },
    async getCurrentUser() {
      return user
    },
    async login() {
      return { access_token: 'initial-403-test-token' }
    },
    async logout() {},
    async logoutAll() {},
  }

  // 1. 403 from CSRF bootstrap preserves authenticated snapshot and clears stale token
  let refreshCalled = false
  const csrfForbiddenManager = new AuthSessionManager(
    {
      ...baseApi,
      async bootstrapCsrf() {
        throw new ApiError(403, 'Request origin is not allowed.')
      },
      async refresh() {
        refreshCalled = true
        return { access_token: 'unused' }
      },
    },
    (tok) => (tok ? setAccessToken(tok) : clearAccessToken()),
    coordinator,
  )
  await csrfForbiddenManager.login({ email: user.email, password: 'secret-password' })
  const csrf403Snapshot = await csrfForbiddenManager.revalidateSession()
  assert.equal(refreshCalled, false)
  assert.equal(csrf403Snapshot.status, 'authenticated')
  assert.equal(csrf403Snapshot.user?.id, user.id)
  assert.match(csrf403Snapshot.notice ?? '', /rejected by the server/i)
  assert.equal(getAccessToken(), null)

  // 2. 403 from refresh preserves authenticated snapshot and clears stale token
  const refreshForbiddenManager = new AuthSessionManager(
    {
      ...baseApi,
      async refresh() {
        throw new ApiError(403, 'CSRF validation failed.')
      },
    },
    (tok) => (tok ? setAccessToken(tok) : clearAccessToken()),
    coordinator,
  )
  await refreshForbiddenManager.login({ email: user.email, password: 'secret-password' })
  const refresh403Snapshot = await refreshForbiddenManager.revalidateSession()
  assert.equal(refresh403Snapshot.status, 'authenticated')
  assert.equal(refresh403Snapshot.user?.id, user.id)
  assert.match(refresh403Snapshot.notice ?? '', /rejected by the server/i)
  assert.equal(getAccessToken(), null)

  // 3. 403 from getCurrentUser during revalidation does not publish unauthenticated
  const meForbiddenManager = new AuthSessionManager(
    {
      ...baseApi,
      async getCurrentUser() {
        if (getAccessToken() === 'fresh-403-test-token') {
          throw new ApiError(403, 'Forbidden')
        }
        return user
      },
    },
    (tok) => (tok ? setAccessToken(tok) : clearAccessToken()),
    coordinator,
  )
  await meForbiddenManager.login({ email: user.email, password: 'secret-password' })
  const me403Snapshot = await meForbiddenManager.revalidateSession()
  assert.equal(me403Snapshot.status, 'authenticated')
  assert.equal(me403Snapshot.profileUnavailable, true)
  assert.equal(getAccessToken(), 'fresh-403-test-token')
})

test('profile modules do not use browser storage or document.cookie', async () => {
  const paths = [
    '../src/profile/types.ts',
    '../src/profile/profileApi.ts',
    '../src/profile/profileValidation.ts',
    '../src/profile/ProfileStore.ts',
    '../src/profile/ProfileProvider.tsx',
    '../src/profile/useProfile.ts',
    '../src/profile/onboardingNavigation.ts',
  ]
  for (const relativePath of paths) {
    const source = await readFile(new URL(relativePath, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/)
  }
})
