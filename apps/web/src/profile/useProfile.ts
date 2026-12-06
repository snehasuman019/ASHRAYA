import { useContext } from 'react'
import { ProfileContext, type ProfileContextValue } from './ProfileContextValue.ts'

export function useOptionalProfile(): ProfileContextValue | null {
  return useContext(ProfileContext)
}

export function useProfile(): ProfileContextValue {
  const context = useContext(ProfileContext)
  if (!context) {
    throw new Error('useProfile must be used inside a ProfileProvider.')
  }
  return context
}
