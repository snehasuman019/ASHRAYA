export const OCCUPATION_CATEGORIES = [
  'student',
  'working_professional',
  'other',
] as const
export type OccupationCategory = (typeof OCCUPATION_CATEGORIES)[number]

export const ACCOMMODATION_TYPES = [
  'shared_flat',
  'private_room',
  'pg_hostel',
  'entire_place',
  'flexible',
] as const
export type AccommodationType = (typeof ACCOMMODATION_TYPES)[number]

export const SMOKING_PREFERENCES = [
  'non_smoker',
  'occasional',
  'smoker_ok',
  'no_preference',
] as const
export type SmokingPreference = (typeof SMOKING_PREFERENCES)[number]

export const DRINKING_PREFERENCES = [
  'non_drinker',
  'social_drinker',
  'drinker_ok',
  'no_preference',
] as const
export type DrinkingPreference = (typeof DRINKING_PREFERENCES)[number]

export const SLEEP_SCHEDULES = ['early_bird', 'night_owl', 'flexible'] as const
export type SleepSchedule = (typeof SLEEP_SCHEDULES)[number]

export const CLEANLINESS_PREFERENCES = [
  'very_tidy',
  'moderate',
  'relaxed',
] as const
export type CleanlinessPreference = (typeof CLEANLINESS_PREFERENCES)[number]

export const FOOD_PREFERENCES = [
  'vegetarian',
  'eggetarian',
  'non_vegetarian',
  'vegan',
  'no_preference',
] as const
export type FoodPreference = (typeof FOOD_PREFERENCES)[number]

export const WORK_STUDY_ROUTINES = [
  'wfh',
  'hybrid',
  'office_campus',
  'shift_based',
  'flexible',
] as const
export type WorkStudyRoutine = (typeof WORK_STUDY_ROUTINES)[number]

export const GUESTS_PREFERENCES = [
  'no_guests',
  'occasional_guests',
  'frequent_guests',
  'flexible',
] as const
export type GuestsPreference = (typeof GUESTS_PREFERENCES)[number]

export const PETS_PREFERENCES = ['no_pets', 'pet_friendly', 'has_pets'] as const
export type PetsPreference = (typeof PETS_PREFERENCES)[number]

export const ROOMMATE_ARRANGEMENTS = [
  'single_roommate',
  'two_to_three',
  'group_ok',
  'flexible',
] as const
export type RoommateArrangement = (typeof ROOMMATE_ARRANGEMENTS)[number]

export const NOISE_TOLERANCES = ['quiet', 'moderate', 'lively'] as const
export type NoiseTolerance = (typeof NOISE_TOLERANCES)[number]

export interface UserProfileResponse {
  id: string
  display_name: string
  bio: string | null
  profile_photo_url: string | null
  age: number | null
  occupation_category: OccupationCategory
  organization_name: string | null
  role_or_course: string | null

  preferred_city: string
  preferred_localities: string[] | null
  budget_min_paise: number | null
  budget_max_paise: number | null
  preferred_move_in_date: string | null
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
  shared_space_expectations: string | null
  noise_tolerance: NoiseTolerance | null
  additional_preferences: string | null

  created_at: string
  updated_at: string
}

export interface UserProfilePutPayload {
  display_name: string
  bio?: string | null
  profile_photo_url?: string | null
  age?: number | null
  occupation_category: OccupationCategory
  organization_name?: string | null
  role_or_course?: string | null

  preferred_city: string
  preferred_localities?: string[] | null
  budget_min_paise?: number | null
  budget_max_paise?: number | null
  preferred_move_in_date?: string | null
  accommodation_type?: AccommodationType | null

  smoking_preference?: SmokingPreference | null
  drinking_preference?: DrinkingPreference | null
  sleep_schedule?: SleepSchedule | null
  cleanliness_preference?: CleanlinessPreference | null
  food_preference?: FoodPreference | null
  work_study_routine?: WorkStudyRoutine | null
  guests_preference?: GuestsPreference | null
  pets_preference?: PetsPreference | null

  roommate_arrangement?: RoommateArrangement | null
  shared_space_expectations?: string | null
  noise_tolerance?: NoiseTolerance | null
  additional_preferences?: string | null
}

export type UserProfilePatchPayload = Partial<UserProfilePutPayload>

export type ProfileStepKey = 'basics' | 'location' | 'lifestyle' | 'expectations'

export interface ProfileCompletionSummary {
  completedSections: ProfileStepKey[]
  missingSections: ProfileStepKey[]
  completedCount: number
  totalCount: number
  percent: number
  hasRequiredCore: boolean
}

export type ProfileLoadStatus =
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'missing'
  | 'error'

export interface ProfileState {
  status: ProfileLoadStatus
  profile: UserProfileResponse | null
  isSaving: boolean
  error: string | null
  authExpired: boolean
}

export interface ProfileOptionItem<T extends string> {
  value: T
  label: string
  hint?: string
}

export const OCCUPATION_OPTIONS: readonly ProfileOptionItem<OccupationCategory>[] = [
  { value: 'student', label: 'Student', hint: 'College, university, or test prep' },
  {
    value: 'working_professional',
    label: 'Working professional',
    hint: 'Full-time, hybrid, or remote work',
  },
  { value: 'other', label: 'Other', hint: 'Freelance, sabbatical, or relocating' },
]

export const ACCOMMODATION_OPTIONS: readonly ProfileOptionItem<AccommodationType>[] = [
  { value: 'shared_flat', label: 'Shared flat' },
  { value: 'private_room', label: 'Private room' },
  { value: 'pg_hostel', label: 'PG / hostel' },
  { value: 'entire_place', label: 'Entire place' },
  { value: 'flexible', label: 'Flexible' },
]

export const SMOKING_OPTIONS: readonly ProfileOptionItem<SmokingPreference>[] = [
  { value: 'non_smoker', label: 'Non-smoker' },
  { value: 'occasional', label: 'Occasional' },
  { value: 'smoker_ok', label: 'Smoker OK' },
  { value: 'no_preference', label: 'No preference' },
]

export const DRINKING_OPTIONS: readonly ProfileOptionItem<DrinkingPreference>[] = [
  { value: 'non_drinker', label: 'Non-drinker' },
  { value: 'social_drinker', label: 'Social drinker' },
  { value: 'drinker_ok', label: 'Drinker OK' },
  { value: 'no_preference', label: 'No preference' },
]

export const SLEEP_SCHEDULE_OPTIONS: readonly ProfileOptionItem<SleepSchedule>[] = [
  { value: 'early_bird', label: 'Early bird' },
  { value: 'night_owl', label: 'Night owl' },
  { value: 'flexible', label: 'Flexible' },
]

export const CLEANLINESS_OPTIONS: readonly ProfileOptionItem<CleanlinessPreference>[] = [
  { value: 'very_tidy', label: 'Very tidy' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'relaxed', label: 'Relaxed' },
]

export const FOOD_OPTIONS: readonly ProfileOptionItem<FoodPreference>[] = [
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'non_vegetarian', label: 'Non-vegetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'no_preference', label: 'No preference' },
]

export const WORK_STUDY_OPTIONS: readonly ProfileOptionItem<WorkStudyRoutine>[] = [
  { value: 'wfh', label: 'Work from home' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'office_campus', label: 'Office / campus' },
  { value: 'shift_based', label: 'Shift-based' },
  { value: 'flexible', label: 'Flexible' },
]

export const GUESTS_OPTIONS: readonly ProfileOptionItem<GuestsPreference>[] = [
  { value: 'no_guests', label: 'No guests' },
  { value: 'occasional_guests', label: 'Occasional guests' },
  { value: 'frequent_guests', label: 'Frequent guests' },
  { value: 'flexible', label: 'Flexible' },
]

export const PETS_OPTIONS: readonly ProfileOptionItem<PetsPreference>[] = [
  { value: 'no_pets', label: 'No pets' },
  { value: 'pet_friendly', label: 'Pet-friendly' },
  { value: 'has_pets', label: 'Has pets' },
]

export const ROOMMATE_ARRANGEMENT_OPTIONS: readonly ProfileOptionItem<RoommateArrangement>[] = [
  { value: 'single_roommate', label: '1 roommate' },
  { value: 'two_to_three', label: '2–3 roommates' },
  { value: 'group_ok', label: 'Group OK' },
  { value: 'flexible', label: 'Flexible' },
]

export const NOISE_TOLERANCE_OPTIONS: readonly ProfileOptionItem<NoiseTolerance>[] = [
  { value: 'quiet', label: 'Quiet' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'lively', label: 'Lively' },
]
