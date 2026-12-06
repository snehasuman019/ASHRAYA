import { useState, type KeyboardEvent } from 'react'
import {
  ProfileOptionGroup,
  ProfileTextField,
} from './ProfileFormPrimitives.tsx'
import {
  PROFILE_OPTION_GROUPS,
  type ProfileFormValues,
} from '../../profile/profileFormState.ts'
import {
  MAX_LOCALITIES,
  type ProfileFieldErrors,
} from '../../profile/profileValidation.ts'
import type { ProfileStepKey } from '../../profile/types.ts'

function PreferredLocalitiesField({
  localities,
  onChange,
  error,
}: {
  localities: string[]
  onChange: (nextLocalities: string[]) => void
  error?: string
}) {
  const [draft, setDraft] = useState('')
  const [localError, setLocalError] = useState('')

  const addLocality = () => {
    const cleaned = draft.trim()
    if (!cleaned) return
    if (cleaned.length > 100) {
      setLocalError('Each area name must be 100 characters or fewer.')
      return
    }
    if (localities.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      setLocalError('That area is already added.')
      return
    }
    if (localities.length >= MAX_LOCALITIES) {
      setLocalError(`You can choose up to ${MAX_LOCALITIES} preferred areas.`)
      return
    }
    setLocalError('')
    onChange([...localities, cleaned])
    setDraft('')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      addLocality()
    }
  }

  const displayedError = error || localError || undefined

  return (
    <div>
      <label
        htmlFor="preferred-locality-input"
        className="mb-2 block text-sm font-semibold text-[#172554]"
      >
        Preferred localities or areas
      </label>
      <div className="flex gap-2">
        <input
          id="preferred-locality-input"
          type="text"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            setLocalError('')
          }}
          onKeyDown={handleKeyDown}
          placeholder="e.g. Indiranagar, Koramangala"
          aria-invalid={Boolean(displayedError)}
          aria-describedby="preferred-locality-hint"
          className="w-full rounded-xl border border-slate-200 bg-[#FBFCFE] px-4 py-3 text-sm text-[#172554] outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#14B8A6] focus:ring-4 focus:ring-[#14B8A6]/15 aria-[invalid=true]:border-rose-400"
        />
        <button
          type="button"
          onClick={addLocality}
          className="shrink-0 rounded-xl border border-[#172554]/20 bg-[#F5F1E8] px-4 py-3 text-sm font-semibold text-[#172554] transition hover:border-[#14B8A6] hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6]"
        >
          Add area
        </button>
      </div>
      <p
        id="preferred-locality-hint"
        className="mt-1.5 text-xs leading-5 text-slate-500"
      >
        Add up to {MAX_LOCALITIES} neighbourhoods or areas—never enter an exact street address.
      </p>
      {displayedError && (
        <p className="mt-1.5 text-sm text-rose-700" role="alert">
          {displayedError}
        </p>
      )}
      {localities.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Selected localities">
          {localities.map((area) => (
            <li
              key={area}
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#14B8A6]/40 bg-teal-50 px-3.5 py-1.5 text-xs font-semibold text-[#172554]"
            >
              <span className="min-w-0 break-words">{area}</span>
              <button
                type="button"
                aria-label={`Remove ${area}`}
                onClick={() =>
                  onChange(localities.filter((item) => item !== area))
                }
                className="shrink-0 rounded-full px-1 text-slate-500 transition hover:bg-white hover:text-[#172554] focus-visible:outline-2 focus-visible:outline-[#14B8A6]"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ProfileStepFields({
  step,
  values,
  errors,
  onChange,
}: {
  step: ProfileStepKey
  values: ProfileFormValues
  errors: ProfileFieldErrors
  onChange: <K extends keyof ProfileFormValues>(
    field: K,
    value: ProfileFormValues[K],
  ) => void
}) {
  if (step === 'basics') {
    return (
      <div className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <ProfileTextField
            id="profile-display-name"
            label="Display name"
            value={values.display_name}
            onChange={(next) => onChange('display_name', next)}
            placeholder="How roommates see your name"
            required
            error={errors.display_name}
          />
          <ProfileTextField
            id="profile-age"
            label="Age (optional)"
            type="number"
            value={values.age}
            onChange={(next) => onChange('age', next)}
            placeholder="18–100"
            hint="Optional. Never share date of birth."
            error={errors.age}
          />
        </div>

        <ProfileOptionGroup
          id="profile-occupation"
          label="Occupation category *"
          options={PROFILE_OPTION_GROUPS.occupation}
          value={values.occupation_category || null}
          allowClear={false}
          onChange={(next) =>
            onChange('occupation_category', next ?? '')
          }
          error={errors.occupation_category}
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <ProfileTextField
            id="profile-organization"
            label="College or organization (optional)"
            value={values.organization_name}
            onChange={(next) => onChange('organization_name', next)}
            placeholder="e.g. IISc Bengaluru, Acme Systems"
            error={errors.organization_name}
          />
          <ProfileTextField
            id="profile-role-course"
            label="Course, degree, or job title (optional)"
            value={values.role_or_course}
            onChange={(next) => onChange('role_or_course', next)}
            placeholder="e.g. M.Tech CS, Product Designer"
            error={errors.role_or_course}
          />
        </div>

        <ProfileTextField
          id="profile-photo-url"
          label="Profile photo URL (optional)"
          type="url"
          value={values.profile_photo_url}
          onChange={(next) => onChange('profile_photo_url', next)}
          placeholder="https://cdn.example.com/avatar.jpg"
          hint="Public HTTPS link only."
          error={errors.profile_photo_url}
        />

        <ProfileTextField
          id="profile-bio"
          label="Short introduction (optional)"
          value={values.bio}
          onChange={(next) => onChange('bio', next)}
          placeholder="Share what kind of home and living vibe you enjoy."
          multiline
          rows={3}
          error={errors.bio}
        />
      </div>
    )
  }

  if (step === 'location') {
    return (
      <div className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <ProfileTextField
            id="profile-city"
            label="Preferred city"
            value={values.preferred_city}
            onChange={(next) => onChange('preferred_city', next)}
            placeholder="e.g. Bengaluru, Pune, Mumbai"
            required
            error={errors.preferred_city}
          />
          <ProfileTextField
            id="profile-move-in-date"
            label="Preferred move-in date (optional)"
            type="date"
            value={values.preferred_move_in_date}
            onChange={(next) => onChange('preferred_move_in_date', next)}
            error={errors.preferred_move_in_date}
          />
        </div>

        <PreferredLocalitiesField
          localities={values.preferred_localities}
          onChange={(next) => onChange('preferred_localities', next)}
          error={errors.preferred_localities}
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <ProfileTextField
            id="profile-budget-min"
            label="Minimum monthly budget (₹)"
            type="number"
            value={values.budget_min_rupees}
            onChange={(next) => onChange('budget_min_rupees', next)}
            placeholder="e.g. 12000"
            hint="Stored securely in paise."
            error={errors.budget_min_paise}
          />
          <ProfileTextField
            id="profile-budget-max"
            label="Maximum monthly budget (₹)"
            type="number"
            value={values.budget_max_rupees}
            onChange={(next) => onChange('budget_max_rupees', next)}
            placeholder="e.g. 22000"
            error={errors.budget_max_paise}
          />
        </div>

        <ProfileOptionGroup
          id="profile-accommodation"
          label="Accommodation type (optional)"
          options={PROFILE_OPTION_GROUPS.accommodation}
          value={values.accommodation_type}
          onChange={(next) => onChange('accommodation_type', next)}
          error={errors.accommodation_type}
        />
      </div>
    )
  }

  if (step === 'lifestyle') {
    return (
      <div className="space-y-6">
        <ProfileOptionGroup
          id="profile-smoking"
          label="Smoking preference"
          options={PROFILE_OPTION_GROUPS.smoking}
          value={values.smoking_preference}
          onChange={(next) => onChange('smoking_preference', next)}
        />
        <ProfileOptionGroup
          id="profile-drinking"
          label="Drinking preference"
          options={PROFILE_OPTION_GROUPS.drinking}
          value={values.drinking_preference}
          onChange={(next) => onChange('drinking_preference', next)}
        />
        <ProfileOptionGroup
          id="profile-sleep"
          label="Sleep schedule"
          options={PROFILE_OPTION_GROUPS.sleep}
          value={values.sleep_schedule}
          onChange={(next) => onChange('sleep_schedule', next)}
        />
        <ProfileOptionGroup
          id="profile-cleanliness"
          label="Cleanliness preference"
          options={PROFILE_OPTION_GROUPS.cleanliness}
          value={values.cleanliness_preference}
          onChange={(next) => onChange('cleanliness_preference', next)}
        />
        <ProfileOptionGroup
          id="profile-food"
          label="Food preference"
          options={PROFILE_OPTION_GROUPS.food}
          value={values.food_preference}
          onChange={(next) => onChange('food_preference', next)}
        />
        <ProfileOptionGroup
          id="profile-work-study"
          label="Work / study arrangement"
          options={PROFILE_OPTION_GROUPS.workStudy}
          value={values.work_study_routine}
          onChange={(next) => onChange('work_study_routine', next)}
        />
        <ProfileOptionGroup
          id="profile-guests"
          label="Guest preference"
          options={PROFILE_OPTION_GROUPS.guests}
          value={values.guests_preference}
          onChange={(next) => onChange('guests_preference', next)}
        />
        <ProfileOptionGroup
          id="profile-pets"
          label="Pet preference"
          options={PROFILE_OPTION_GROUPS.pets}
          value={values.pets_preference}
          onChange={(next) => onChange('pets_preference', next)}
        />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <ProfileOptionGroup
        id="profile-roommate-arrangement"
        label="Preferred roommate arrangement"
        options={PROFILE_OPTION_GROUPS.arrangement}
        value={values.roommate_arrangement}
        onChange={(next) => onChange('roommate_arrangement', next)}
      />
      <ProfileOptionGroup
        id="profile-noise"
        label="Noise tolerance"
        options={PROFILE_OPTION_GROUPS.noise}
        value={values.noise_tolerance}
        onChange={(next) => onChange('noise_tolerance', next)}
      />
      <ProfileTextField
        id="profile-shared-space"
        label="Shared-space expectations (optional)"
        value={values.shared_space_expectations}
        onChange={(next) => onChange('shared_space_expectations', next)}
        placeholder="e.g. Clean kitchen after cooking, shared chore rotation on weekends."
        multiline
        rows={3}
        error={errors.shared_space_expectations}
      />
      <ProfileTextField
        id="profile-additional"
        label="Additional preferences (optional)"
        value={values.additional_preferences}
        onChange={(next) => onChange('additional_preferences', next)}
        placeholder="Anything else helpful for a compatible home."
        multiline
        rows={3}
        error={errors.additional_preferences}
      />
    </div>
  )
}
