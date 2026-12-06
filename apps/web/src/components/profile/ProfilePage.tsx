import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthContext.tsx'
import { SubmissionGate } from '../../auth/SubmissionGate.ts'
import type { AppPath } from '../../auth/routeAccess.ts'
import { ONBOARDING_STEPS } from '../../profile/onboardingNavigation.ts'
import {
  PROFILE_OPTION_GROUPS,
  buildStepPatchPayload,
  findOptionLabel,
  formatBudgetRangeLabel,
  profileResponseToFormValues,
  type ProfileFormValues,
} from '../../profile/profileFormState.ts'
import {
  validateProfilePhotoUrl,
  type ProfileFieldErrors,
} from '../../profile/profileValidation.ts'
import type { ProfileStepKey } from '../../profile/types.ts'
import { useProfile } from '../../profile/useProfile.ts'
import {
  ProfileSectionCard,
  ProfileStatusBanner,
} from './ProfileFormPrimitives.tsx'
import { ProfileStepFields } from './ProfileStepFields.tsx'

function DetailItem({
  label,
  value,
}: {
  label: string
  value: string | null | undefined
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-100 bg-[#FBFCFE] p-4">
      <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
        {label}
      </dt>
      <dd className="mt-1.5 break-words text-sm font-medium text-[#172554]">
        {value && value.trim() ? value : 'Not specified'}
      </dd>
    </div>
  )
}

export function ProfilePage({
  onNavigate,
}: {
  onNavigate: (path: AppPath, replace?: boolean) => void
}) {
  const auth = useAuth()
  const profile = useProfile()
  const submitGate = useRef(new SubmissionGate())
  const logoutGate = useRef(new SubmissionGate())

  const [editingSection, setEditingSection] = useState<ProfileStepKey | null>(
    null,
  )
  const [editValues, setEditValues] = useState<ProfileFormValues | null>(null)
  const [fieldErrors, setFieldErrors] = useState<ProfileFieldErrors>({})
  const [successMessage, setSuccessMessage] = useState('')
  const [recheckNotice, setRecheckNotice] = useState('')
  const [logoutError, setLogoutError] = useState('')
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null)
  const [isSavingSection, setIsSavingSection] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  useEffect(() => {
    if (profile.status === 'missing') {
      onNavigate('/onboarding', true)
    }
  }, [profile.status, onNavigate])

  const startEditing = (section: ProfileStepKey) => {
    if (!profile.profile) return
    profile.clearError()
    setSuccessMessage('')
    setFieldErrors({})
    setEditValues(profileResponseToFormValues(profile.profile))
    setEditingSection(section)
  }

  const cancelEditing = () => {
    setEditingSection(null)
    setEditValues(null)
    setFieldErrors({})
  }

  const updateEditField = <K extends keyof ProfileFormValues>(
    field: K,
    nextValue: ProfileFormValues[K],
  ) => {
    setEditValues((previous) =>
      previous ? { ...previous, [field]: nextValue } : previous,
    )
    profile.clearError()
    setFieldErrors((previous) => {
      const next = { ...previous }
      if (field === 'budget_min_rupees') delete next.budget_min_paise
      else if (field === 'budget_max_rupees') delete next.budget_max_paise
      else delete next[field as keyof ProfileFieldErrors]
      return next
    })
  }

  const handleSaveSection = async (
    event: FormEvent<HTMLFormElement>,
    section: ProfileStepKey,
  ) => {
    event.preventDefault()
    if (!editValues) return
    setSuccessMessage('')
    profile.clearError()

    const patchResult = buildStepPatchPayload(
      section,
      editValues,
      profile.profile,
    )
    if (!patchResult.payload) {
      setFieldErrors(patchResult.errors)
      return
    }

    await submitGate.current.run(async () => {
      try {
        await profile.updateProfile(patchResult.payload!)
        setEditingSection(null)
        setEditValues(null)
        setFieldErrors({})
        setSuccessMessage('Profile updated.')
      } catch {
        // ProfileStore surfaces safe error state.
      }
    }, setIsSavingSection)
  }

  const handleRecheckSession = async () => {
    setRecheckNotice('')
    const snapshot = await auth.revalidateSession()
    if (snapshot.status === 'authenticated') {
      if (snapshot.notice) {
        setRecheckNotice(snapshot.notice)
        return
      }
      if (profile.status === 'error' || !profile.profile) {
        await profile.reload()
      } else {
        profile.clearError()
      }
    }
  }

  const handleSignOut = async () => {
    setLogoutError('')
    await logoutGate.current.run(async () => {
      try {
        await auth.logoutCurrentSession()
        onNavigate('/login')
      } catch {
        setLogoutError(
          'We could not confirm sign-out. Your session may still be active. Please try again.',
        )
      }
    }, setIsLoggingOut)
  }

  const busy = isSavingSection || profile.isSaving
  const current = profile.profile
  const safePhotoUrl = current?.profile_photo_url
    ? validateProfilePhotoUrl(current.profile_photo_url).value
    : null
  const showAvatarImage = Boolean(safePhotoUrl && failedPhotoUrl !== safePhotoUrl)

  return (
    <main className="min-h-screen bg-[#F5F1E8] text-[#172554]">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="text-xl font-extrabold tracking-[0.12em] text-[#172554] sm:text-2xl"
        >
          ASHRAYA<span className="text-[#14B8A6]">.</span>
        </button>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button
            type="button"
            onClick={() => onNavigate('/onboarding')}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-[#172554] transition hover:border-[#14B8A6]"
          >
            Onboarding wizard
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/account')}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-[#172554] transition hover:border-[#14B8A6]"
          >
            Account
          </button>
          <button
            type="button"
            disabled={isLoggingOut}
            aria-busy={isLoggingOut}
            onClick={() => void handleSignOut()}
            className="rounded-xl bg-[#172554] px-4 py-2 font-semibold text-white transition hover:bg-[#20366f] disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-6 px-5 pb-16 sm:px-8">
        {logoutError && (
          <ProfileStatusBanner tone="error" message={logoutError} />
        )}

        {recheckNotice && (
          <ProfileStatusBanner tone="warning" message={recheckNotice} />
        )}

        {(profile.status === 'idle' || profile.status === 'loading') && (
          <div
            className="flex items-center gap-3 rounded-3xl border border-[#172554]/10 bg-white p-8 text-sm font-semibold text-[#172554]"
            aria-busy="true"
            role="status"
          >
            <span
              className="h-5 w-5 animate-spin rounded-full border-2 border-[#14B8A6]/30 border-t-[#14B8A6]"
              aria-hidden="true"
            />
            Loading your profile…
          </div>
        )}

        {profile.status === 'error' && profile.error && (
          <ProfileStatusBanner
            tone={profile.authExpired ? 'warning' : 'error'}
            message={profile.error}
            actionLabel={profile.authExpired ? 'Recheck session' : 'Try again'}
            onAction={() =>
              void (profile.authExpired
                ? handleRecheckSession()
                : profile.reload())
            }
          />
        )}

        {current && (
          <>
            {profile.error && (
              <ProfileStatusBanner
                tone={profile.authExpired ? 'warning' : 'error'}
                message={profile.error}
                actionLabel={profile.authExpired ? 'Recheck session' : undefined}
                onAction={
                  profile.authExpired
                    ? () => void handleRecheckSession()
                    : undefined
                }
              />
            )}

            {successMessage && (
              <ProfileStatusBanner tone="success" message={successMessage} />
            )}

            {/* Overview & Completion */}
            <section className="rounded-3xl bg-[#172554] p-6 text-white shadow-xl sm:p-8">
              <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
                <div className="flex min-w-0 items-center gap-4">
                  {showAvatarImage && safePhotoUrl ? (
                    <img
                      src={safePhotoUrl}
                      alt={`${current.display_name} avatar`}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedPhotoUrl(safePhotoUrl)}
                      className="h-16 w-16 shrink-0 rounded-2xl border-2 border-[#14B8A6] object-cover"
                    />
                  ) : (
                    <div
                      className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#14B8A6]/20 text-2xl font-bold text-[#14B8A6]"
                      aria-hidden="true"
                    >
                      {current.display_name.slice(0, 1).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-300">
                      {findOptionLabel(
                        PROFILE_OPTION_GROUPS.occupation,
                        current.occupation_category,
                      )}
                    </p>
                    <h1 className="mt-1 break-words text-3xl font-bold tracking-tight">
                      {current.display_name}
                    </h1>
                    <p className="mt-1 break-words text-sm text-blue-100/80">
                      Looking in {current.preferred_city}
                      {current.age !== null ? ` • ${current.age} yrs` : ''}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white/10 p-4 md:min-w-[240px]">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.12em] text-teal-200">
                    <span>Profile completion</span>
                    <span>{profile.completion.percent}%</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-[#14B8A6] transition-all"
                      style={{ width: `${profile.completion.percent}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-blue-100/80">
                    {profile.completion.completedCount} of{' '}
                    {profile.completion.totalCount} sections completed
                  </p>
                  {profile.completion.missingSections.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(
                          `/onboarding?step=${profile.completion.missingSections[0]}` as AppPath,
                        )
                      }
                      className="mt-2 text-xs font-semibold text-[#F59E0B] underline underline-offset-4"
                    >
                      Complete{' '}
                      {
                        ONBOARDING_STEPS.find(
                          (step) =>
                            step.key === profile.completion.missingSections[0],
                        )?.title
                      }
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Section 1: Personal information */}
            <ProfileSectionCard
              eyebrow="Section 1"
              title="Personal information"
              description="Basic background and introduction shown in your roommate profile."
            >
              {editingSection === 'basics' && editValues ? (
                <form
                  noValidate
                  onSubmit={(event) => void handleSaveSection(event, 'basics')}
                  aria-busy={busy}
                >
                  <ProfileStepFields
                    step="basics"
                    values={editValues}
                    errors={fieldErrors}
                    onChange={updateEditField}
                  />
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#172554] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#20366f] disabled:opacity-60"
                    >
                      {busy ? 'Saving…' : 'Save changes'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={cancelEditing}
                      className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-[#172554]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <DetailItem label="Display name" value={current.display_name} />
                    <DetailItem
                      label="Age"
                      value={current.age !== null ? String(current.age) : null}
                    />
                    <DetailItem
                      label="Occupation"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.occupation,
                        current.occupation_category,
                      )}
                    />
                    <DetailItem
                      label="College / organization"
                      value={current.organization_name}
                    />
                    <DetailItem
                      label="Course / role"
                      value={current.role_or_course}
                    />
                    <DetailItem
                      label="Bio"
                      value={current.bio}
                    />
                  </dl>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => startEditing('basics')}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-[#172554] transition hover:border-[#14B8A6]"
                    >
                      Edit personal information
                    </button>
                  </div>
                </>
              )}
            </ProfileSectionCard>

            {/* Section 2: Location & budget */}
            <ProfileSectionCard
              eyebrow="Section 2"
              title="Location & budget"
              description="Preferred neighbourhoods, move-in timing, and monthly budget."
            >
              {editingSection === 'location' && editValues ? (
                <form
                  noValidate
                  onSubmit={(event) => void handleSaveSection(event, 'location')}
                  aria-busy={busy}
                >
                  <ProfileStepFields
                    step="location"
                    values={editValues}
                    errors={fieldErrors}
                    onChange={updateEditField}
                  />
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#172554] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#20366f] disabled:opacity-60"
                    >
                      {busy ? 'Saving…' : 'Save changes'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={cancelEditing}
                      className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-[#172554]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <DetailItem
                      label="Preferred city"
                      value={current.preferred_city}
                    />
                    <DetailItem
                      label="Preferred localities"
                      value={
                        current.preferred_localities?.join(', ') ?? null
                      }
                    />
                    <DetailItem
                      label="Monthly budget"
                      value={formatBudgetRangeLabel(
                        current.budget_min_paise,
                        current.budget_max_paise,
                      )}
                    />
                    <DetailItem
                      label="Move-in date"
                      value={current.preferred_move_in_date}
                    />
                    <DetailItem
                      label="Accommodation type"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.accommodation,
                        current.accommodation_type,
                      )}
                    />
                  </dl>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => startEditing('location')}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-[#172554] transition hover:border-[#14B8A6]"
                    >
                      Edit location & budget
                    </button>
                  </div>
                </>
              )}
            </ProfileSectionCard>

            {/* Section 3: Lifestyle preferences */}
            <ProfileSectionCard
              eyebrow="Section 3"
              title="Lifestyle preferences"
              description="Daily habits that shape comfortable shared living."
            >
              {editingSection === 'lifestyle' && editValues ? (
                <form
                  noValidate
                  onSubmit={(event) => void handleSaveSection(event, 'lifestyle')}
                  aria-busy={busy}
                >
                  <ProfileStepFields
                    step="lifestyle"
                    values={editValues}
                    errors={fieldErrors}
                    onChange={updateEditField}
                  />
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#172554] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#20366f] disabled:opacity-60"
                    >
                      {busy ? 'Saving…' : 'Save changes'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={cancelEditing}
                      className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-[#172554]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <DetailItem
                      label="Smoking"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.smoking,
                        current.smoking_preference,
                      )}
                    />
                    <DetailItem
                      label="Drinking"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.drinking,
                        current.drinking_preference,
                      )}
                    />
                    <DetailItem
                      label="Sleep schedule"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.sleep,
                        current.sleep_schedule,
                      )}
                    />
                    <DetailItem
                      label="Cleanliness"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.cleanliness,
                        current.cleanliness_preference,
                      )}
                    />
                    <DetailItem
                      label="Food preference"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.food,
                        current.food_preference,
                      )}
                    />
                    <DetailItem
                      label="Work / study"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.workStudy,
                        current.work_study_routine,
                      )}
                    />
                    <DetailItem
                      label="Guests"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.guests,
                        current.guests_preference,
                      )}
                    />
                    <DetailItem
                      label="Pets"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.pets,
                        current.pets_preference,
                      )}
                    />
                  </dl>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => startEditing('lifestyle')}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-[#172554] transition hover:border-[#14B8A6]"
                    >
                      Edit lifestyle
                    </button>
                  </div>
                </>
              )}
            </ProfileSectionCard>

            {/* Section 4: Roommate expectations */}
            <ProfileSectionCard
              eyebrow="Section 4"
              title="Roommate expectations"
              description="House arrangement, noise comfort, and shared-space expectations."
            >
              {editingSection === 'expectations' && editValues ? (
                <form
                  noValidate
                  onSubmit={(event) =>
                    void handleSaveSection(event, 'expectations')
                  }
                  aria-busy={busy}
                >
                  <ProfileStepFields
                    step="expectations"
                    values={editValues}
                    errors={fieldErrors}
                    onChange={updateEditField}
                  />
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#172554] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#20366f] disabled:opacity-60"
                    >
                      {busy ? 'Saving…' : 'Save changes'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={cancelEditing}
                      className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-[#172554]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <DetailItem
                      label="Roommate arrangement"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.arrangement,
                        current.roommate_arrangement,
                      )}
                    />
                    <DetailItem
                      label="Noise tolerance"
                      value={findOptionLabel(
                        PROFILE_OPTION_GROUPS.noise,
                        current.noise_tolerance,
                      )}
                    />
                    <DetailItem
                      label="Shared-space expectations"
                      value={current.shared_space_expectations}
                    />
                    <DetailItem
                      label="Additional preferences"
                      value={current.additional_preferences}
                    />
                  </dl>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => startEditing('expectations')}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-[#172554] transition hover:border-[#14B8A6]"
                    >
                      Edit expectations
                    </button>
                  </div>
                </>
              )}
            </ProfileSectionCard>
          </>
        )}
      </div>
    </main>
  )
}
