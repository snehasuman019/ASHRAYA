import { ApiError } from '../api/client.ts'
import {
  OCCUPATION_CATEGORIES,
  type OccupationCategory,
  type ProfileCompletionSummary,
  type ProfileStepKey,
  type UserProfilePatchPayload,
  type UserProfilePutPayload,
  type UserProfileResponse,
} from './types.ts'

export const MAX_MONTHLY_BUDGET_PAISE = 1_000_000_000
export const MAX_LOCALITIES = 10

export type ProfileFieldErrors = Partial<
  Record<keyof UserProfilePutPayload, string>
>

function isValidCalendarIsoDate(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false
  const [year, month, day] = isoDate.split('-').map((part) => Number.parseInt(part, 10))
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const utcDate = new Date(Date.UTC(year, month - 1, day))
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  )
}

function hasDisallowedControlChars(
  value: string,
  allowNewlines = false,
): boolean {
  for (const ch of value) {
    const code = ch.charCodeAt(0)
    if (allowNewlines && (code === 10 || code === 13)) continue
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function normalizeOptionalText(
  value: string | null | undefined,
  {
    fieldLabel,
    maxLength,
    allowNewlines = false,
  }: {
    fieldLabel: string
    maxLength: number
    allowNewlines?: boolean
  },
): { value: string | null; error?: string } {
  if (value === undefined || value === null) return { value: null }
  const cleaned = value.trim()
  if (!cleaned) return { value: null }

  if (hasDisallowedControlChars(cleaned, allowNewlines)) {
    return {
      value: null,
      error: `${fieldLabel} contains unsupported control characters.`,
    }
  }
  if (cleaned.length > maxLength) {
    return {
      value: null,
      error: `${fieldLabel} must be ${maxLength} characters or fewer.`,
    }
  }
  return { value: cleaned }
}

export function rupeesToPaise(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null
    return Math.round(value * 100)
  }
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return Number.NaN
  const [rupeesPart, paisePart = ''] = trimmed.split('.')
  const rupees = Number.parseInt(rupeesPart, 10)
  const paise = Number.parseInt(paisePart.padEnd(2, '0'), 10)
  return rupees * 100 + paise
}

export function paiseToRupeesInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return ''
  if (!Number.isInteger(paise) || paise < 0) return ''
  const rupees = Math.floor(paise / 100)
  const remainder = paise % 100
  return remainder === 0 ? String(rupees) : `${rupees}.${String(remainder).padStart(2, '0')}`
}

export function formatMonthlyBudgetInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || !Number.isInteger(paise) || paise < 0) {
    return ''
  }
  const rupees = paise / 100
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(rupees)
}

/**
 * Validates optional profile photo URLs before submission and avatar rendering.
 *
 * Intentionally stricter than the backend on raw IP literals: the client rejects
 * all IPv4/IPv6 literals and requires a public HTTPS DNS hostname because browser JS
 * lacks Python's `ipaddress` classifier for private/CGNAT/IPv4-mapped ranges, while
 * user avatars belong on HTTPS domain-hosted media endpoints. The backend remains
 * authoritative for SSRF enforcement via `ipaddress.ip_address`.
 */
export function validateProfilePhotoUrl(
  value: string | null | undefined,
): { value: string | null; error?: string } {
  if (value === undefined || value === null) return { value: null }
  const cleaned = value.trim()
  if (!cleaned) return { value: null }
  if (cleaned.length > 512) {
    return { value: null, error: 'Photo URL must be 512 characters or fewer.' }
  }
  if (hasDisallowedControlChars(cleaned) || /\s/.test(cleaned)) {
    return {
      value: null,
      error: 'Photo URL must not contain spaces or control characters.',
    }
  }
  let parsed: URL
  try {
    parsed = new URL(cleaned)
  } catch {
    return { value: null, error: 'Enter a valid HTTPS photo URL.' }
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  const isIpLiteral = /^[\d.]+$/.test(host) || host.startsWith('[') || host.includes(':')
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    cleaned.includes('@') ||
    !host ||
    isIpLiteral ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain')
  ) {
    return { value: null, error: 'Photo URL must be a valid public HTTPS URL.' }
  }
  return { value: cleaned }
}

export function normalizeLocalities(
  items: readonly string[] | null | undefined,
): { value: string[] | null; error?: string } {
  if (!items || items.length === 0) return { value: null }
  const normalized: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const cleaned = item.trim()
    if (!cleaned) continue
    if (hasDisallowedControlChars(cleaned)) {
      return {
        value: null,
        error: 'Preferred localities contain unsupported control characters.',
      }
    }
    if (cleaned.length > 100) {
      return {
        value: null,
        error: 'Each preferred locality must be 100 characters or fewer.',
      }
    }
    const folded = cleaned.toLowerCase()
    if (!seen.has(folded)) {
      seen.add(folded)
      normalized.push(cleaned)
    }
  }
  if (normalized.length > MAX_LOCALITIES) {
    return {
      value: null,
      error: `Choose up to ${MAX_LOCALITIES} preferred areas.`,
    }
  }
  return { value: normalized.length > 0 ? normalized : null }
}

export function validateProfilePutPayload(
  input: UserProfilePutPayload,
): { payload: UserProfilePutPayload | null; errors: ProfileFieldErrors } {
  const errors: ProfileFieldErrors = {}

  const displayName = input.display_name.trim()
  if (displayName.length < 2 || displayName.length > 80) {
    errors.display_name = 'Display name must be between 2 and 80 characters.'
  } else if (hasDisallowedControlChars(displayName)) {
    errors.display_name = 'Display name contains unsupported control characters.'
  }

  if (!OCCUPATION_CATEGORIES.includes(input.occupation_category as OccupationCategory)) {
    errors.occupation_category = 'Select your occupation category.'
  }

  const preferredCity = input.preferred_city.trim()
  if (preferredCity.length < 2 || preferredCity.length > 100) {
    errors.preferred_city = 'Preferred city must be between 2 and 100 characters.'
  } else if (hasDisallowedControlChars(preferredCity)) {
    errors.preferred_city = 'Preferred city contains unsupported control characters.'
  }

  const bio = normalizeOptionalText(input.bio, {
    fieldLabel: 'Bio',
    maxLength: 1000,
    allowNewlines: true,
  })
  if (bio.error) errors.bio = bio.error

  const photo = validateProfilePhotoUrl(input.profile_photo_url)
  if (photo.error) errors.profile_photo_url = photo.error

  if (input.age !== undefined && input.age !== null) {
    if (!Number.isInteger(input.age) || input.age < 18 || input.age > 100) {
      errors.age = 'Age must be a whole number between 18 and 100.'
    }
  }

  const org = normalizeOptionalText(input.organization_name, {
    fieldLabel: 'College or organization',
    maxLength: 160,
  })
  if (org.error) errors.organization_name = org.error

  const role = normalizeOptionalText(input.role_or_course, {
    fieldLabel: 'Course, degree, or job title',
    maxLength: 160,
  })
  if (role.error) errors.role_or_course = role.error

  const localities = normalizeLocalities(input.preferred_localities)
  if (localities.error) errors.preferred_localities = localities.error

  const minBudget = input.budget_min_paise ?? null
  const maxBudget = input.budget_max_paise ?? null
  if (
    minBudget !== null &&
    (!Number.isInteger(minBudget) || minBudget < 0 || minBudget > MAX_MONTHLY_BUDGET_PAISE)
  ) {
    errors.budget_min_paise = 'Enter a valid minimum monthly budget.'
  }
  if (
    maxBudget !== null &&
    (!Number.isInteger(maxBudget) || maxBudget < 0 || maxBudget > MAX_MONTHLY_BUDGET_PAISE)
  ) {
    errors.budget_max_paise = 'Enter a valid maximum monthly budget.'
  }
  if (
    minBudget !== null &&
    maxBudget !== null &&
    !errors.budget_min_paise &&
    !errors.budget_max_paise &&
    minBudget > maxBudget
  ) {
    errors.budget_max_paise = 'Maximum budget must be at least minimum budget.'
  }

  const moveIn = input.preferred_move_in_date?.trim() || null
  if (moveIn !== null) {
    if (
      !isValidCalendarIsoDate(moveIn) ||
      moveIn < '2020-01-01' ||
      moveIn > '2100-12-31'
    ) {
      errors.preferred_move_in_date = 'Enter a valid move-in date.'
    }
  }

  const sharedSpace = normalizeOptionalText(input.shared_space_expectations, {
    fieldLabel: 'Shared-space expectations',
    maxLength: 500,
    allowNewlines: true,
  })
  if (sharedSpace.error) errors.shared_space_expectations = sharedSpace.error

  const additional = normalizeOptionalText(input.additional_preferences, {
    fieldLabel: 'Additional preferences',
    maxLength: 1000,
    allowNewlines: true,
  })
  if (additional.error) errors.additional_preferences = additional.error

  if (Object.keys(errors).length > 0) {
    return { payload: null, errors }
  }

  return {
    payload: {
      ...input,
      display_name: displayName,
      bio: bio.value,
      profile_photo_url: photo.value,
      age: input.age ?? null,
      organization_name: org.value,
      role_or_course: role.value,
      preferred_city: preferredCity,
      preferred_localities: localities.value,
      budget_min_paise: minBudget,
      budget_max_paise: maxBudget,
      preferred_move_in_date: moveIn,
      shared_space_expectations: sharedSpace.value,
      additional_preferences: additional.value,
    },
    errors: {},
  }
}

export function validateBudgetPatchMerge(
  patch: UserProfilePatchPayload,
  existing: UserProfileResponse | null,
): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {}
  const minBudget =
    'budget_min_paise' in patch
      ? (patch.budget_min_paise ?? null)
      : (existing?.budget_min_paise ?? null)
  const maxBudget =
    'budget_max_paise' in patch
      ? (patch.budget_max_paise ?? null)
      : (existing?.budget_max_paise ?? null)

  if (
    minBudget !== null &&
    (!Number.isInteger(minBudget) || minBudget < 0 || minBudget > MAX_MONTHLY_BUDGET_PAISE)
  ) {
    errors.budget_min_paise = 'Enter a valid minimum monthly budget.'
  }
  if (
    maxBudget !== null &&
    (!Number.isInteger(maxBudget) || maxBudget < 0 || maxBudget > MAX_MONTHLY_BUDGET_PAISE)
  ) {
    errors.budget_max_paise = 'Enter a valid maximum monthly budget.'
  }
  if (
    minBudget !== null &&
    maxBudget !== null &&
    !errors.budget_min_paise &&
    !errors.budget_max_paise &&
    minBudget > maxBudget
  ) {
    errors.budget_max_paise = 'Maximum budget must be at least minimum budget.'
  }
  return errors
}

export function computeProfileCompletion(
  profile: UserProfileResponse | null,
): ProfileCompletionSummary {
  const steps: ProfileStepKey[] = [
    'basics',
    'location',
    'lifestyle',
    'expectations',
  ]
  if (!profile) {
    return {
      completedSections: [],
      missingSections: steps,
      completedCount: 0,
      totalCount: steps.length,
      percent: 0,
      hasRequiredCore: false,
    }
  }

  const hasBasics = Boolean(profile.display_name && profile.occupation_category)
  const hasLocation = Boolean(profile.preferred_city)
  const hasLifestyle = Boolean(
    profile.smoking_preference ||
      profile.drinking_preference ||
      profile.sleep_schedule ||
      profile.cleanliness_preference ||
      profile.food_preference ||
      profile.work_study_routine ||
      profile.guests_preference ||
      profile.pets_preference,
  )
  const hasExpectations = Boolean(
    profile.roommate_arrangement ||
      profile.shared_space_expectations ||
      profile.noise_tolerance ||
      profile.additional_preferences,
  )

  const statusMap: Record<ProfileStepKey, boolean> = {
    basics: hasBasics,
    location: hasLocation,
    lifestyle: hasLifestyle,
    expectations: hasExpectations,
  }
  const completedSections = steps.filter((step) => statusMap[step])
  const missingSections = steps.filter((step) => !statusMap[step])

  return {
    completedSections,
    missingSections,
    completedCount: completedSections.length,
    totalCount: steps.length,
    percent: Math.round((completedSections.length / steps.length) * 100),
    hasRequiredCore: hasBasics && hasLocation,
  }
}

export function getProfileErrorMessage(
  error: unknown,
  operation: 'load' | 'save',
): string {
  if (!(error instanceof ApiError)) {
    return 'We could not reach ASHRAYA. Check your connection and try again.'
  }
  if (error.status === 401) {
    return 'Your session has expired. Recheck your session or sign in again.'
  }
  if (error.status === 403) {
    return 'This account cannot access profile settings right now.'
  }
  if (error.status === 404) {
    return 'No profile has been created for this account yet.'
  }
  if (error.status === 422) {
    return 'Some profile details need attention. Review the highlighted fields and try again.'
  }
  return operation === 'load'
    ? 'We could not load your profile right now. Please try again.'
    : 'We could not save your profile right now. Please try again.'
}
