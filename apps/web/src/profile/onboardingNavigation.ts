import type { AuthStatus } from '../auth/AuthSessionManager.ts'
import type { ProfileLoadStatus, ProfileStepKey } from './types.ts'

export interface OnboardingStepMeta {
  key: ProfileStepKey
  title: string
  subtitle: string
  required: boolean
}

export const ONBOARDING_STEPS: readonly OnboardingStepMeta[] = [
  {
    key: 'basics',
    title: 'Basic information',
    subtitle: 'How roommates get to know you',
    required: true,
  },
  {
    key: 'location',
    title: 'Location & budget',
    subtitle: 'Where and how you want to live',
    required: true,
  },
  {
    key: 'lifestyle',
    title: 'Lifestyle',
    subtitle: 'Daily habits and shared routines',
    required: false,
  },
  {
    key: 'expectations',
    title: 'Roommate expectations',
    subtitle: 'House rhythm and shared spaces',
    required: false,
  },
]

export function getNextOnboardingStep(
  current: ProfileStepKey,
): ProfileStepKey | null {
  const index = ONBOARDING_STEPS.findIndex((step) => step.key === current)
  if (index === -1 || index >= ONBOARDING_STEPS.length - 1) return null
  return ONBOARDING_STEPS[index + 1].key
}

export function getPreviousOnboardingStep(
  current: ProfileStepKey,
): ProfileStepKey | null {
  const index = ONBOARDING_STEPS.findIndex((step) => step.key === current)
  if (index <= 0) return null
  return ONBOARDING_STEPS[index - 1].key
}

export type ProtectedProfileRouteDecision =
  | { kind: 'auth-guard'; authStatus: Exclude<AuthStatus, 'authenticated'> }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'onboarding' }
  | { kind: 'profile' }

export function resolveProtectedProfileState(
  authStatus: AuthStatus,
  profileStatus: ProfileLoadStatus,
): ProtectedProfileRouteDecision {
  if (authStatus !== 'authenticated') {
    return { kind: 'auth-guard', authStatus }
  }
  if (profileStatus === 'idle' || profileStatus === 'loading') {
    return { kind: 'loading' }
  }
  if (profileStatus === 'error') {
    return { kind: 'error' }
  }
  if (profileStatus === 'missing') {
    return { kind: 'onboarding' }
  }
  return { kind: 'profile' }
}
