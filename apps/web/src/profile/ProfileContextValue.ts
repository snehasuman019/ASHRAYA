import { createContext } from 'react'
import type {
  ProfileCompletionSummary,
  ProfileState,
  UserProfilePatchPayload,
  UserProfilePutPayload,
  UserProfileResponse,
} from './types.ts'

export interface ProfileContextValue extends ProfileState {
  completion: ProfileCompletionSummary
  reload: () => Promise<ProfileState>
  replaceProfile: (
    payload: UserProfilePutPayload,
  ) => Promise<UserProfileResponse | null>
  updateProfile: (
    payload: UserProfilePatchPayload,
  ) => Promise<UserProfileResponse | null>
  clearError: () => void
}

export const ProfileContext = createContext<ProfileContextValue | null>(null)
