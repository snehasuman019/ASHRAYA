import { StrictMode, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client.ts'
import { AuthProvider, useAuth } from '../src/auth/AuthContext.tsx'
import { AuthSessionManager } from '../src/auth/AuthSessionManager.ts'
import {
  ProfileOptionGroup,
  ProfileSectionCard,
  ProfileStatusBanner,
  ProfileStepIndicator,
  ProfileTextField,
} from '../src/components/profile/ProfileFormPrimitives.tsx'
import { ProfileProvider } from '../src/profile/ProfileProvider.tsx'
import { ProfileStore } from '../src/profile/ProfileStore.ts'
import { useProfile } from '../src/profile/useProfile.ts'
import { OCCUPATION_OPTIONS, type OccupationCategory } from '../src/profile/types.ts'

const user = {
  id: 'user-1',
  email: 'person@example.com',
  is_active: true,
  is_verified: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const sampleProfile = {
  id: 'profile-1',
  display_name: 'Aarav Mehta',
  bio: null,
  profile_photo_url: null,
  age: 25,
  occupation_category: 'working_professional' as const,
  organization_name: null,
  role_or_course: null,
  preferred_city: 'Bengaluru',
  preferred_localities: ['Indiranagar'],
  budget_min_paise: 1_500_000,
  budget_max_paise: 2_200_000,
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
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function createAuthCoordinator() {
  const listeners = new Set<
    (event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) => void
  >()
  return {
    withCookieMutationLock: vi.fn(async <T,>(operation: () => Promise<T>) => operation()),
    subscribe(
      listener: (event: {
        type: 'login' | 'logout' | 'logout-all'
        occurredAt: number
      }) => void,
    ) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    broadcast() {},
    emit(event: { type: 'login' | 'logout' | 'logout-all'; occurredAt: number }) {
      listeners.forEach((listener) => listener(event))
    },
  }
}

function ProbeConsumer() {
  const auth = useAuth()
  const profile = useProfile()
  return (
    <div>
      <p data-testid="auth-status">{auth.status}</p>
      <p data-testid="profile-status">{profile.status}</p>
      <p data-testid="profile-name">{profile.profile?.display_name ?? 'none'}</p>
      <p data-testid="profile-percent">{profile.completion.percent}</p>
      {profile.error && <p role="alert">{profile.error}</p>}
      <button
        type="button"
        onClick={() =>
          void profile.replaceProfile({
            display_name: 'Aarav Mehta',
            occupation_category: 'working_professional',
            preferred_city: 'Bengaluru',
          })
        }
      >
        Save profile
      </button>
      <button
        type="button"
        onClick={() => void profile.updateProfile({ preferred_city: 'Pune' })}
      >
        Patch city
      </button>
    </div>
  )
}

function PrimitiveHarness() {
  const [name, setName] = useState('')
  const [occupation, setOccupation] = useState<OccupationCategory | null>(null)
  const [bannerClicked, setBannerClicked] = useState(false)

  return (
    <div>
      <ProfileStepIndicator
        activeStep="basics"
        completedSteps={[]}
        onSelectStep={() => {}}
      />
      <ProfileSectionCard
        eyebrow="Step 1"
        title="Basic information"
        description="Introduce yourself."
      >
        <ProfileTextField
          id="display-name"
          label="Display name"
          value={name}
          onChange={setName}
          required
          error={!name ? 'Display name is required.' : undefined}
        />
        <ProfileOptionGroup
          id="occupation"
          label="Occupation"
          options={OCCUPATION_OPTIONS}
          value={occupation}
          onChange={setOccupation}
        />
        <ProfileStatusBanner
          tone="warning"
          message="Your session needs rechecking."
          actionLabel={bannerClicked ? 'Checked' : 'Check session'}
          onAction={() => setBannerClicked(true)}
        />
      </ProfileSectionCard>
    </div>
  )
}

afterEach(() => {
  cleanup()
})

describe('profile frontend architecture', () => {
  it('loads profile once when authenticated under StrictMode and clears it on cross-tab logout', async () => {
    const coordinator = createAuthCoordinator()
    const authManager = new AuthSessionManager(
      {
        async bootstrapCsrf() {
          return 'csrf-proof'
        },
        async refresh() {
          return { access_token: 'access-token' }
        },
        async getCurrentUser() {
          return user
        },
        async login() {
          return { access_token: 'access-token' }
        },
        async logout() {},
        async logoutAll() {},
      },
      () => {},
      coordinator,
    )

    const getMyProfileOrNull = vi.fn(async () => sampleProfile)
    const store = new ProfileStore({
      getMyProfileOrNull,
      async putMyProfile() {
        return sampleProfile
      },
      async patchMyProfile() {
        return { ...sampleProfile, preferred_city: 'Pune' }
      },
    })

    render(
      <StrictMode>
        <AuthProvider manager={authManager}>
          <ProfileProvider store={store}>
            <ProbeConsumer />
          </ProfileProvider>
        </AuthProvider>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('profile-status').textContent).toBe('loaded')
    })
    expect(getMyProfileOrNull).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('profile-name').textContent).toBe('Aarav Mehta')
    expect(screen.getByTestId('profile-percent').textContent).toBe('50')

    act(() => {
      coordinator.emit({ type: 'logout-all', occurredAt: Date.now() + 1 })
    })

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('unauthenticated')
      expect(screen.getByTestId('profile-status').textContent).toBe('idle')
      expect(screen.getByTestId('profile-name').textContent).toBe('none')
    })
  })

  it('transitions to missing on 404, saves via PUT and PATCH, and does not query while unauthenticated', async () => {
    const coordinator = createAuthCoordinator()
    const authManager = new AuthSessionManager(
      {
        async bootstrapCsrf() {
          throw new ApiError(401, 'not signed in')
        },
        async refresh() {
          return { access_token: 'unused' }
        },
        async getCurrentUser() {
          return user
        },
        async login() {
          return { access_token: 'login-token' }
        },
        async logout() {},
        async logoutAll() {},
      },
      () => {},
      coordinator,
    )

    const getMyProfileOrNull = vi.fn(async () => null)
    const putMyProfile = vi.fn(async () => sampleProfile)
    const patchMyProfile = vi.fn(async () => ({
      ...sampleProfile,
      preferred_city: 'Pune',
    }))
    const store = new ProfileStore({
      getMyProfileOrNull,
      putMyProfile,
      patchMyProfile,
    })

    render(
      <AuthProvider manager={authManager}>
        <ProfileProvider store={store}>
          <ProbeConsumer />
        </ProfileProvider>
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('unauthenticated')
    })
    expect(getMyProfileOrNull).not.toHaveBeenCalled()

    await act(async () => {
      await authManager.login({
        email: 'person@example.com',
        password: 'valid-password',
      })
    })

    await waitFor(() => {
      expect(screen.getByTestId('profile-status').textContent).toBe('missing')
    })
    expect(getMyProfileOrNull).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() => {
      expect(screen.getByTestId('profile-status').textContent).toBe('loaded')
    })
    expect(putMyProfile).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Patch city' }))
    await waitFor(() => {
      expect(patchMyProfile).toHaveBeenCalledWith({ preferred_city: 'Pune' })
    })
  })

  it('renders accessible reusable profile form primitives', () => {
    render(<PrimitiveHarness />)

    expect(
      screen.getByRole('button', { name: /Step 1/i }).getAttribute('aria-current'),
    ).toBe('step')

    const input = screen.getByLabelText(/Display name/i) as HTMLInputElement
    expect(input.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(input, { target: { value: 'Aarav' } })
    expect(input.getAttribute('aria-invalid')).toBe('false')

    const studentButton = screen.getByRole('button', { name: /Student/i })
    expect(studentButton.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(studentButton)
    expect(studentButton.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(studentButton)
    expect(studentButton.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: 'Check session' }))
    expect(screen.getByRole('button', { name: 'Checked' })).toBeTruthy()
  })

  it('resets ProfileStore and loads the new profile when switching from Account A to Account B', async () => {
    let activeUser = {
      ...user,
      id: 'account-a',
      email: 'account-a@example.com',
    }
    const profilesByUser: Record<string, typeof sampleProfile> = {
      'account-a': { ...sampleProfile, id: 'p-a', display_name: 'Account A User' },
      'account-b': { ...sampleProfile, id: 'p-b', display_name: 'Account B User' },
    }

    const coordinator = createAuthCoordinator()
    const authManager = new AuthSessionManager(
      {
        async bootstrapCsrf() {
          return 'csrf'
        },
        async refresh() {
          return { access_token: `token-${activeUser.id}` }
        },
        async getCurrentUser() {
          return activeUser
        },
        async login() {
          return { access_token: `login-${activeUser.id}` }
        },
        async logout() {},
        async logoutAll() {},
      },
      () => {},
      coordinator,
    )

    const store = new ProfileStore({
      getMyProfileOrNull: vi.fn(async () => profilesByUser[activeUser.id]),
      async putMyProfile() {
        return sampleProfile
      },
      async patchMyProfile() {
        return sampleProfile
      },
    })

    render(
      <StrictMode>
        <AuthProvider manager={authManager}>
          <ProfileProvider store={store}>
            <ProbeConsumer />
          </ProfileProvider>
        </AuthProvider>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('profile-name').textContent).toBe('Account A User')
    })

    // Switch directly to Account B without leaving Account A profile stale
    activeUser = {
      ...user,
      id: 'account-b',
      email: 'account-b@example.com',
    }
    await act(async () => {
      await authManager.login({
        email: 'account-b@example.com',
        password: 'valid-password',
      })
    })

    await waitFor(() => {
      expect(screen.getByTestId('profile-name').textContent).toBe('Account B User')
    })
  })
})
