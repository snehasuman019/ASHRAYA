import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthContext.tsx'
import { SubmissionGate } from '../../auth/SubmissionGate.ts'
import type { AppPath } from '../../auth/routeAccess.ts'
import {
  ONBOARDING_STEPS,
  getNextOnboardingStep,
  getPreviousOnboardingStep,
} from '../../profile/onboardingNavigation.ts'
import {
  buildProfilePutPayload,
  buildStepPatchPayload,
  createEmptyProfileFormValues,
  hasUnsavedProfileChanges,
  mergeServerProfileValues,
  profileResponseToFormValues,
  type ProfileFormValues,
} from '../../profile/profileFormState.ts'
import type { ProfileFieldErrors } from '../../profile/profileValidation.ts'
import type { ProfileStepKey } from '../../profile/types.ts'
import { useProfile } from '../../profile/useProfile.ts'
import {
  ProfileSectionCard,
  ProfileStatusBanner,
  ProfileStepIndicator,
} from './ProfileFormPrimitives.tsx'
import { ProfileStepFields } from './ProfileStepFields.tsx'

function readStepFromQuery(): ProfileStepKey | null {
  const param = new URLSearchParams(window.location.search).get('step')
  if (
    param === 'basics' ||
    param === 'location' ||
    param === 'lifestyle' ||
    param === 'expectations'
  ) {
    return param
  }
  return null
}

function writeStepToQuery(step: ProfileStepKey): void {
  const url = new URL(window.location.href)
  url.searchParams.set('step', step)
  window.history.replaceState({}, '', `${url.pathname}${url.search}`)
}

const STEP_FIELD_KEYS: Record<ProfileStepKey, (keyof ProfileFieldErrors)[]> = {
  basics: [
    'display_name',
    'age',
    'occupation_category',
    'organization_name',
    'role_or_course',
    'profile_photo_url',
    'bio',
  ],
  location: [
    'preferred_city',
    'preferred_localities',
    'budget_min_paise',
    'budget_max_paise',
    'preferred_move_in_date',
    'accommodation_type',
  ],
  lifestyle: [
    'smoking_preference',
    'drinking_preference',
    'sleep_schedule',
    'cleanliness_preference',
    'food_preference',
    'work_study_routine',
    'guests_preference',
    'pets_preference',
  ],
  expectations: [
    'roommate_arrangement',
    'noise_tolerance',
    'shared_space_expectations',
    'additional_preferences',
  ],
}

const STEP_FORM_VALUE_KEYS: Record<ProfileStepKey, (keyof ProfileFormValues)[]> = {
  basics: [
    'display_name',
    'age',
    'occupation_category',
    'organization_name',
    'role_or_course',
    'profile_photo_url',
    'bio',
  ],
  location: [
    'preferred_city',
    'preferred_localities',
    'budget_min_rupees',
    'budget_max_rupees',
    'preferred_move_in_date',
    'accommodation_type',
  ],
  lifestyle: [
    'smoking_preference',
    'drinking_preference',
    'sleep_schedule',
    'cleanliness_preference',
    'food_preference',
    'work_study_routine',
    'guests_preference',
    'pets_preference',
  ],
  expectations: [
    'roommate_arrangement',
    'shared_space_expectations',
    'noise_tolerance',
    'additional_preferences',
  ],
}

export function OnboardingPage({
  onNavigate,
}: {
  onNavigate: (path: AppPath, replace?: boolean) => void
}) {
  const auth = useAuth()
  const profile = useProfile()
  const submitGate = useRef(new SubmissionGate())
  const logoutGate = useRef(new SubmissionGate())

  const [lastSyncKey, setLastSyncKey] = useState<string>('loading')
  const [stepInitialized, setStepInitialized] = useState(false)
  const [activeStep, setActiveStep] = useState<ProfileStepKey>(
    () => readStepFromQuery() ?? 'basics',
  )
  const [values, setValues] = useState<ProfileFormValues>(() =>
    createEmptyProfileFormValues(),
  )
  const [serverValues, setServerValues] = useState<ProfileFormValues | null>(null)
  const [lastSavedStep, setLastSavedStep] = useState<ProfileStepKey | null>(null)
  const [fieldErrors, setFieldErrors] = useState<ProfileFieldErrors>({})
  const [saveNotice, setSaveNotice] = useState('')
  const [recheckNotice, setRecheckNotice] = useState('')
  const [logoutError, setLogoutError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const syncKey =
    profile.status === 'idle'
      ? 'idle'
      : profile.status === 'missing'
        ? 'missing'
        : profile.status === 'loaded' && profile.profile
          ? `loaded:${profile.profile.created_at}:${profile.profile.updated_at}`
          : 'loading'

  if (syncKey !== lastSyncKey) {
    setLastSyncKey(syncKey)
    setLastSavedStep(null)
    if (syncKey === 'idle') {
      setValues(createEmptyProfileFormValues())
      setServerValues(null)
      setStepInitialized(false)
    } else if (syncKey.startsWith('loaded:') && profile.profile) {
      const nextServer = profileResponseToFormValues(profile.profile)
      const savedKeys = lastSavedStep ? STEP_FORM_VALUE_KEYS[lastSavedStep] : []
      setValues(
        mergeServerProfileValues(values, serverValues, nextServer, savedKeys),
      )
      setServerValues(nextServer)
      if (!stepInitialized) {
        setStepInitialized(true)
        const requestedStep = readStepFromQuery()
        setActiveStep(
          requestedStep ?? profile.completion.missingSections[0] ?? 'basics',
        )
      }
    } else if (syncKey === 'missing' && !stepInitialized) {
      setStepInitialized(true)
      setActiveStep(readStepFromQuery() ?? 'basics')
    }
  }

  useEffect(() => {
    if (profile.status === 'loaded' || profile.status === 'missing') {
      writeStepToQuery(activeStep)
    }
  }, [profile.status, activeStep])

  const updateField = <K extends keyof ProfileFormValues>(
    field: K,
    nextValue: ProfileFormValues[K],
  ) => {
    setValues((previous) => ({ ...previous, [field]: nextValue }))
    setSaveNotice('')
    profile.clearError()
    setFieldErrors((previous) => {
      const next = { ...previous }
      if (field === 'budget_min_rupees') delete next.budget_min_paise
      else if (field === 'budget_max_rupees') delete next.budget_max_paise
      else delete next[field as keyof ProfileFieldErrors]
      return next
    })
  }

  const selectStep = (target: ProfileStepKey) => {
    setFieldErrors({})
    setSaveNotice('')
    setActiveStep(target)
    writeStepToQuery(target)
  }

  const currentMeta =
    ONBOARDING_STEPS.find((step) => step.key === activeStep) ?? ONBOARDING_STEPS[0]
  const previousStep = getPreviousOnboardingStep(activeStep)
  const nextStep = getNextOnboardingStep(activeStep)

  const handleContinueOrSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaveNotice('')
    profile.clearError()

    if (profile.status === 'missing' && activeStep === 'basics') {
      const stepValidation = buildStepPatchPayload('basics', values, null)
      if (!stepValidation.payload) {
        setFieldErrors(stepValidation.errors)
        return
      }
      setFieldErrors({})
      selectStep('location')
      return
    }

    if (profile.status === 'missing') {
      const stepValidation = buildStepPatchPayload(activeStep, values, null)
      if (!stepValidation.payload) {
        setFieldErrors(stepValidation.errors)
        return
      }
      const fullBuild = buildProfilePutPayload(values)
      if (!fullBuild.payload) {
        setFieldErrors(fullBuild.errors)
        const firstInvalidStep = ONBOARDING_STEPS.find((step) =>
          STEP_FIELD_KEYS[step.key].some((field) => Boolean(fullBuild.errors[field])),
        )
        if (firstInvalidStep && firstInvalidStep.key !== activeStep) {
          selectStep(firstInvalidStep.key)
          setFieldErrors(fullBuild.errors)
        }
        return
      }

      await submitGate.current.run(async () => {
        try {
          await profile.replaceProfile(fullBuild.payload!)
          setFieldErrors({})
          if (nextStep) {
            selectStep(nextStep)
            setSaveNotice('Profile created. Continue customizing your preferences.')
          } else {
            onNavigate('/profile')
          }
        } catch {
          // ProfileStore surfaces safe error state.
        }
      }, setIsSubmitting)
      return
    }

    const patchResult = buildStepPatchPayload(
      activeStep,
      values,
      profile.profile,
    )
    if (!patchResult.payload) {
      setFieldErrors(patchResult.errors)
      return
    }

    await submitGate.current.run(async () => {
      setLastSavedStep(activeStep)
      try {
        await profile.updateProfile(patchResult.payload!)
        setFieldErrors({})
        if (nextStep) {
          selectStep(nextStep)
          setSaveNotice('Changes saved.')
        } else {
          onNavigate('/profile')
        }
      } catch {
        setLastSavedStep(null)
        // ProfileStore surfaces safe error state.
      }
    }, setIsSubmitting)
  }

  const handleSaveCurrentStepOnly = async () => {
    setSaveNotice('')
    profile.clearError()

    if (profile.status === 'missing') {
      const fullBuild = buildProfilePutPayload(values)
      if (!fullBuild.payload) {
        setFieldErrors(fullBuild.errors)
        return
      }
      await submitGate.current.run(async () => {
        try {
          await profile.replaceProfile(fullBuild.payload!)
          setFieldErrors({})
          setSaveNotice('Profile saved.')
        } catch {
          // Handled via ProfileStore.
        }
      }, setIsSubmitting)
      return
    }

    const patchResult = buildStepPatchPayload(
      activeStep,
      values,
      profile.profile,
    )
    if (!patchResult.payload) {
      setFieldErrors(patchResult.errors)
      return
    }

    await submitGate.current.run(async () => {
      setLastSavedStep(activeStep)
      try {
        await profile.updateProfile(patchResult.payload!)
        setFieldErrors({})
        setSaveNotice('Changes saved.')
      } catch {
        setLastSavedStep(null)
        // Handled via ProfileStore.
      }
    }, setIsSubmitting)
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

  const handleDiscardUnsaved = () => {
    if (!profile.profile) return
    const saved = profileResponseToFormValues(profile.profile)
    setServerValues(saved)
    setValues(saved)
    setFieldErrors({})
    setSaveNotice('Unsaved changes discarded.')
    profile.clearError()
  }

  const hasUnsavedChanges =
    profile.status === 'loaded' &&
    serverValues !== null &&
    hasUnsavedProfileChanges(values, serverValues)

  const busy = isSubmitting || profile.isSaving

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
          {profile.status === 'loaded' && (
            <button
              type="button"
              onClick={() => onNavigate('/profile')}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-[#172554] transition hover:border-[#14B8A6]"
            >
              View profile
            </button>
          )}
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

        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0f766e]">
            Profile setup
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#172554] sm:text-4xl">
            Tell future roommates how you live
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Your preferences stay private until matching opens, and you control every detail.
          </p>
        </div>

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

        {(profile.status === 'missing' || profile.status === 'loaded') && (
          <>
            <ProfileStepIndicator
              activeStep={activeStep}
              completedSteps={profile.completion.completedSections}
              onSelectStep={
                profile.status === 'loaded' ? selectStep : undefined
              }
            />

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

            {saveNotice && (
              <ProfileStatusBanner tone="success" message={saveNotice} />
            )}

            <form
              noValidate
              onSubmit={(event) => void handleContinueOrSave(event)}
              aria-busy={busy}
            >
              <ProfileSectionCard
                eyebrow={`Step ${ONBOARDING_STEPS.findIndex((s) => s.key === activeStep) + 1} of 4`}
                title={currentMeta.title}
                description={currentMeta.subtitle}
              >
                <ProfileStepFields
                  step={activeStep}
                  values={values}
                  errors={fieldErrors}
                  onChange={updateField}
                />

                <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-6">
                  <div className="flex flex-wrap gap-3">
                    {previousStep && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => selectStep(previousStep)}
                        className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#172554] transition hover:border-[#14B8A6] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Back
                      </button>
                    )}

                    {(profile.status === 'loaded' || activeStep !== 'basics') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveCurrentStepOnly()}
                        className="rounded-xl border border-[#14B8A6] bg-teal-50 px-5 py-3 text-sm font-semibold text-[#172554] transition hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {busy ? 'Saving…' : 'Save'}
                      </button>
                    )}

                    {hasUnsavedChanges && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleDiscardUnsaved}
                        className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-60"
                      >
                        Discard changes
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-3">
                    {profile.status === 'loaded' && nextStep && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => selectStep(nextStep)}
                        className="rounded-xl px-4 py-3 text-sm font-semibold text-slate-600 transition hover:text-[#172554] disabled:opacity-60"
                      >
                        Skip step
                      </button>
                    )}

                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#172554] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-950/10 transition hover:bg-[#20366f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busy
                        ? 'Saving…'
                        : nextStep
                          ? profile.status === 'missing' && activeStep === 'basics'
                            ? 'Continue'
                            : 'Save & continue'
                          : 'Complete profile'}
                    </button>
                  </div>
                </div>
              </ProfileSectionCard>
            </form>
          </>
        )}
      </div>
    </main>
  )
}
