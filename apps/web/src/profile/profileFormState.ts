import {
  formatMonthlyBudgetInr,
  normalizeLocalities,
  paiseToRupeesInput,
  rupeesToPaise,
  validateBudgetPatchMerge,
  validateProfilePhotoUrl,
  validateProfilePutPayload,
  type ProfileFieldErrors,
} from './profileValidation.ts'
import {
  ACCOMMODATION_OPTIONS,
  CLEANLINESS_OPTIONS,
  DRINKING_OPTIONS,
  FOOD_OPTIONS,
  GUESTS_OPTIONS,
  NOISE_TOLERANCE_OPTIONS,
  OCCUPATION_CATEGORIES,
  OCCUPATION_OPTIONS,
  PETS_OPTIONS,
  ROOMMATE_ARRANGEMENT_OPTIONS,
  SLEEP_SCHEDULE_OPTIONS,
  SMOKING_OPTIONS,
  WORK_STUDY_OPTIONS,
  type AccommodationType,
  type CleanlinessPreference,
  type DrinkingPreference,
  type FoodPreference,
  type GuestsPreference,
  type NoiseTolerance,
  type OccupationCategory,
  type PetsPreference,
  type ProfileOptionItem,
  type ProfileStepKey,
  type RoommateArrangement,
  type SleepSchedule,
  type SmokingPreference,
  type UserProfilePatchPayload,
  type UserProfilePutPayload,
  type UserProfileResponse,
  type WorkStudyRoutine,
} from './types.ts'

export interface ProfileFormValues {
  display_name: string
  age: string
  occupation_category: OccupationCategory | ''
  organization_name: string
  role_or_course: string
  profile_photo_url: string
  bio: string

  preferred_city: string
  preferred_localities: string[]
  budget_min_rupees: string
  budget_max_rupees: string
  preferred_move_in_date: string
  accommodation_type: AccommodationType | null

  smoking_preference: SmokingPreference | null
  drinking_preference: DrinkingPreference | null
  sleep_schedule: SleepSchedule | null
  cleanliness_preference: CleanlinessPreference | null
  food_preference: FoodPreference | null
  work_study_routine: WorkStudyRoutine | null
  guests_preference: GuestsPreference | null
  pets_preference: PetsPreference | null

  roommate_arrangement: RoommateArrangement | null
  shared_space_expectations: string
  noise_tolerance: NoiseTolerance | null
  additional_preferences: string
}

export function createEmptyProfileFormValues(): ProfileFormValues {
  return {
    display_name: '',
    age: '',
    occupation_category: '',
    organization_name: '',
    role_or_course: '',
    profile_photo_url: '',
    bio: '',
    preferred_city: '',
    preferred_localities: [],
    budget_min_rupees: '',
    budget_max_rupees: '',
    preferred_move_in_date: '',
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
    shared_space_expectations: '',
    noise_tolerance: null,
    additional_preferences: '',
  }
}

export function profileResponseToFormValues(
  profile: UserProfileResponse,
): ProfileFormValues {
  return {
    display_name: profile.display_name,
    age: profile.age !== null ? String(profile.age) : '',
    occupation_category: profile.occupation_category,
    organization_name: profile.organization_name ?? '',
    role_or_course: profile.role_or_course ?? '',
    profile_photo_url: profile.profile_photo_url ?? '',
    bio: profile.bio ?? '',
    preferred_city: profile.preferred_city,
    preferred_localities: profile.preferred_localities
      ? [...profile.preferred_localities]
      : [],
    budget_min_rupees: paiseToRupeesInput(profile.budget_min_paise),
    budget_max_rupees: paiseToRupeesInput(profile.budget_max_paise),
    preferred_move_in_date: profile.preferred_move_in_date ?? '',
    accommodation_type: profile.accommodation_type,
    smoking_preference: profile.smoking_preference,
    drinking_preference: profile.drinking_preference,
    sleep_schedule: profile.sleep_schedule,
    cleanliness_preference: profile.cleanliness_preference,
    food_preference: profile.food_preference,
    work_study_routine: profile.work_study_routine,
    guests_preference: profile.guests_preference,
    pets_preference: profile.pets_preference,
    roommate_arrangement: profile.roommate_arrangement,
    shared_space_expectations: profile.shared_space_expectations ?? '',
    noise_tolerance: profile.noise_tolerance,
    additional_preferences: profile.additional_preferences ?? '',
  }
}

function parseOptionalAge(rawAge: string): { value: number | null; error?: string } {
  const trimmed = rawAge.trim()
  if (!trimmed) return { value: null }
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: 'Age must be a whole number between 18 and 100.' }
  }
  const parsed = Number.parseInt(trimmed, 10)
  if (parsed < 18 || parsed > 100) {
    return { value: null, error: 'Age must be between 18 and 100.' }
  }
  return { value: parsed }
}

function parseOptionalBudgetPaise(
  rawRupees: string,
  label: string,
): { value: number | null; error?: string } {
  const trimmed = rawRupees.trim()
  if (!trimmed) return { value: null }
  const paise = rupeesToPaise(trimmed)
  if (paise === null || Number.isNaN(paise) || !Number.isInteger(paise)) {
    return {
      value: null,
      error: `${label} must be a non-negative amount with up to 2 decimals.`,
    }
  }
  return { value: paise }
}

function optionalStringOrNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export function buildProfilePutPayload(
  values: ProfileFormValues,
): { payload: UserProfilePutPayload | null; errors: ProfileFieldErrors } {
  const errors: ProfileFieldErrors = {}
  const ageResult = parseOptionalAge(values.age)
  if (ageResult.error) errors.age = ageResult.error

  const minResult = parseOptionalBudgetPaise(
    values.budget_min_rupees,
    'Minimum budget',
  )
  if (minResult.error) errors.budget_min_paise = minResult.error

  const maxResult = parseOptionalBudgetPaise(
    values.budget_max_rupees,
    'Maximum budget',
  )
  if (maxResult.error) errors.budget_max_paise = maxResult.error

  const rawPut: UserProfilePutPayload = {
    display_name: values.display_name,
    age: ageResult.value,
    occupation_category: (values.occupation_category || 'invalid') as OccupationCategory,
    organization_name: optionalStringOrNull(values.organization_name),
    role_or_course: optionalStringOrNull(values.role_or_course),
    profile_photo_url: optionalStringOrNull(values.profile_photo_url),
    bio: optionalStringOrNull(values.bio),
    preferred_city: values.preferred_city,
    preferred_localities:
      values.preferred_localities.length > 0 ? values.preferred_localities : null,
    budget_min_paise: minResult.value,
    budget_max_paise: maxResult.value,
    preferred_move_in_date: optionalStringOrNull(values.preferred_move_in_date),
    accommodation_type: values.accommodation_type ?? null,
    smoking_preference: values.smoking_preference ?? null,
    drinking_preference: values.drinking_preference ?? null,
    sleep_schedule: values.sleep_schedule ?? null,
    cleanliness_preference: values.cleanliness_preference ?? null,
    food_preference: values.food_preference ?? null,
    work_study_routine: values.work_study_routine ?? null,
    guests_preference: values.guests_preference ?? null,
    pets_preference: values.pets_preference ?? null,
    roommate_arrangement: values.roommate_arrangement ?? null,
    shared_space_expectations: optionalStringOrNull(values.shared_space_expectations),
    noise_tolerance: values.noise_tolerance ?? null,
    additional_preferences: optionalStringOrNull(values.additional_preferences),
  }

  const validated = validateProfilePutPayload(rawPut)
  const mergedErrors = { ...validated.errors, ...errors }
  if (Object.keys(mergedErrors).length > 0) {
    return { payload: null, errors: mergedErrors }
  }
  return { payload: validated.payload, errors: {} }
}

export function buildStepPatchPayload(
  step: ProfileStepKey,
  values: ProfileFormValues,
  existing: UserProfileResponse | null = null,
): { payload: UserProfilePatchPayload | null; errors: ProfileFieldErrors } {
  const errors: ProfileFieldErrors = {}

  if (step === 'basics') {
    const ageResult = parseOptionalAge(values.age)
    if (ageResult.error) errors.age = ageResult.error

    const photoResult = validateProfilePhotoUrl(values.profile_photo_url)
    if (photoResult.error) errors.profile_photo_url = photoResult.error

    const displayName = values.display_name.trim()
    if (displayName.length < 2 || displayName.length > 80) {
      errors.display_name = 'Display name must be between 2 and 80 characters.'
    }

    if (
      !OCCUPATION_CATEGORIES.includes(
        values.occupation_category as OccupationCategory,
      )
    ) {
      errors.occupation_category = 'Select your occupation category.'
    }

    const fullValidation = validateProfilePutPayload({
      display_name: values.display_name,
      age: ageResult.value,
      occupation_category: (values.occupation_category || 'student') as OccupationCategory,
      organization_name: optionalStringOrNull(values.organization_name),
      role_or_course: optionalStringOrNull(values.role_or_course),
      profile_photo_url: photoResult.value,
      bio: optionalStringOrNull(values.bio),
      preferred_city: 'Bengaluru',
    })
    for (const key of [
      'display_name',
      'organization_name',
      'role_or_course',
      'bio',
    ] as const) {
      if (fullValidation.errors[key]) errors[key] = fullValidation.errors[key]
    }

    if (Object.keys(errors).length > 0 || !fullValidation.payload) {
      return { payload: null, errors }
    }
    return {
      payload: {
        display_name: fullValidation.payload.display_name,
        age: ageResult.value,
        occupation_category: values.occupation_category as OccupationCategory,
        organization_name: fullValidation.payload.organization_name ?? null,
        role_or_course: fullValidation.payload.role_or_course ?? null,
        profile_photo_url: photoResult.value,
        bio: fullValidation.payload.bio ?? null,
      },
      errors: {},
    }
  }

  if (step === 'location') {
    const minResult = parseOptionalBudgetPaise(
      values.budget_min_rupees,
      'Minimum budget',
    )
    if (minResult.error) errors.budget_min_paise = minResult.error

    const maxResult = parseOptionalBudgetPaise(
      values.budget_max_rupees,
      'Maximum budget',
    )
    if (maxResult.error) errors.budget_max_paise = maxResult.error

    const localitiesResult = normalizeLocalities(values.preferred_localities)
    if (localitiesResult.error) {
      errors.preferred_localities = localitiesResult.error
    }

    const fullValidation = validateProfilePutPayload({
      display_name: 'Valid Name',
      occupation_category: 'student',
      preferred_city: values.preferred_city,
      preferred_localities: localitiesResult.value,
      budget_min_paise: minResult.value,
      budget_max_paise: maxResult.value,
      preferred_move_in_date: optionalStringOrNull(values.preferred_move_in_date),
      accommodation_type: values.accommodation_type ?? null,
    })

    for (const key of [
      'preferred_city',
      'preferred_localities',
      'budget_min_paise',
      'budget_max_paise',
      'preferred_move_in_date',
    ] as const) {
      if (fullValidation.errors[key] && !errors[key]) {
        errors[key] = fullValidation.errors[key]
      }
    }

    const patch: UserProfilePatchPayload = {
      preferred_city: values.preferred_city.trim(),
      preferred_localities: localitiesResult.value,
      budget_min_paise: minResult.value,
      budget_max_paise: maxResult.value,
      preferred_move_in_date: optionalStringOrNull(values.preferred_move_in_date),
      accommodation_type: values.accommodation_type ?? null,
    }
    const mergedErrors = validateBudgetPatchMerge(patch, existing)
    Object.assign(errors, mergedErrors)

    if (Object.keys(errors).length > 0 || !fullValidation.payload) {
      return { payload: null, errors }
    }
    return {
      payload: {
        ...patch,
        preferred_city: fullValidation.payload.preferred_city,
        preferred_move_in_date: fullValidation.payload.preferred_move_in_date ?? null,
      },
      errors: {},
    }
  }

  if (step === 'lifestyle') {
    return {
      payload: {
        smoking_preference: values.smoking_preference ?? null,
        drinking_preference: values.drinking_preference ?? null,
        sleep_schedule: values.sleep_schedule ?? null,
        cleanliness_preference: values.cleanliness_preference ?? null,
        food_preference: values.food_preference ?? null,
        work_study_routine: values.work_study_routine ?? null,
        guests_preference: values.guests_preference ?? null,
        pets_preference: values.pets_preference ?? null,
      },
      errors: {},
    }
  }

  const fullValidation = validateProfilePutPayload({
    display_name: 'Valid Name',
    occupation_category: 'student',
    preferred_city: 'Bengaluru',
    roommate_arrangement: values.roommate_arrangement ?? null,
    shared_space_expectations: optionalStringOrNull(values.shared_space_expectations),
    noise_tolerance: values.noise_tolerance ?? null,
    additional_preferences: optionalStringOrNull(values.additional_preferences),
  })
  for (const key of [
    'shared_space_expectations',
    'additional_preferences',
  ] as const) {
    if (fullValidation.errors[key]) errors[key] = fullValidation.errors[key]
  }
  if (Object.keys(errors).length > 0 || !fullValidation.payload) {
    return { payload: null, errors }
  }
  return {
    payload: {
      roommate_arrangement: values.roommate_arrangement ?? null,
      shared_space_expectations:
        fullValidation.payload.shared_space_expectations ?? null,
      noise_tolerance: values.noise_tolerance ?? null,
      additional_preferences: fullValidation.payload.additional_preferences ?? null,
    },
    errors: {},
  }
}

export function findOptionLabel<T extends string>(
  options: readonly ProfileOptionItem<T>[],
  value: T | null | undefined,
): string {
  if (!value) return 'Not specified'
  return options.find((option) => option.value === value)?.label ?? value
}

export function formatBudgetRangeLabel(
  minPaise: number | null,
  maxPaise: number | null,
): string {
  if (minPaise === null && maxPaise === null) return 'Not specified'
  if (minPaise !== null && maxPaise !== null) {
    return `${formatMonthlyBudgetInr(minPaise)} – ${formatMonthlyBudgetInr(maxPaise)} / month`
  }
  if (minPaise !== null) {
    return `From ${formatMonthlyBudgetInr(minPaise)} / month`
  }
  return `Up to ${formatMonthlyBudgetInr(maxPaise)} / month`
}

export const PROFILE_OPTION_GROUPS = {
  occupation: OCCUPATION_OPTIONS,
  accommodation: ACCOMMODATION_OPTIONS,
  smoking: SMOKING_OPTIONS,
  drinking: DRINKING_OPTIONS,
  sleep: SLEEP_SCHEDULE_OPTIONS,
  cleanliness: CLEANLINESS_OPTIONS,
  food: FOOD_OPTIONS,
  workStudy: WORK_STUDY_OPTIONS,
  guests: GUESTS_OPTIONS,
  pets: PETS_OPTIONS,
  arrangement: ROOMMATE_ARRANGEMENT_OPTIONS,
  noise: NOISE_TOLERANCE_OPTIONS,
}

function areDraftFieldValuesEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index])
  }
  return a === b
}

export function hasUnsavedProfileChanges(
  draft: ProfileFormValues,
  baseline: ProfileFormValues,
): boolean {
  return (Object.keys(baseline) as (keyof ProfileFormValues)[]).some(
    (key) => !areDraftFieldValuesEqual(draft[key], baseline[key]),
  )
}

export function mergeServerProfileValues(
  draft: ProfileFormValues,
  previousBaseline: ProfileFormValues | null,
  nextServer: ProfileFormValues,
  savedKeys: readonly (keyof ProfileFormValues)[] = [],
): ProfileFormValues {
  if (!previousBaseline) {
    return nextServer
  }
  const savedSet = new Set<keyof ProfileFormValues>(savedKeys)
  const merged = { ...nextServer }
  const mutable = merged as Record<
    keyof ProfileFormValues,
    ProfileFormValues[keyof ProfileFormValues]
  >
  for (const key of Object.keys(nextServer) as (keyof ProfileFormValues)[]) {
    if (!savedSet.has(key) && !areDraftFieldValuesEqual(draft[key], previousBaseline[key])) {
      mutable[key] = draft[key]
    }
  }
  return merged
}
