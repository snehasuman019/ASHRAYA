import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useAuth } from '../auth/AuthContext.tsx'
import { ProfileContext } from './ProfileContextValue.ts'
import { ProfileStore } from './ProfileStore.ts'
import { computeProfileCompletion } from './profileValidation.ts'

const defaultProfileStore = new ProfileStore()

export function ProfileProvider({
  children,
  store = defaultProfileStore,
  autoLoad = true,
}: {
  children: ReactNode
  store?: ProfileStore
  autoLoad?: boolean
}) {
  const { status: authStatus, user } = useAuth()
  const userId = user?.id ?? null
  const previousUserIdRef = useRef<string | null>(null)
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  )

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      previousUserIdRef.current = null
      store.reset()
      return
    }
    if (
      userId !== null &&
      previousUserIdRef.current !== null &&
      previousUserIdRef.current !== userId
    ) {
      previousUserIdRef.current = userId
      store.reset()
      return
    }
    if (userId !== null) {
      previousUserIdRef.current = userId
    }
    if (autoLoad && state.status === 'idle') {
      void store.load()
    }
  }, [authStatus, userId, autoLoad, state.status, store])

  const completion = useMemo(
    () => computeProfileCompletion(state.profile),
    [state.profile],
  )

  const value = useMemo(
    () => ({
      ...state,
      completion,
      reload: () => store.load({ force: true }),
      replaceProfile: store.replaceProfile.bind(store),
      updateProfile: store.updateProfile.bind(store),
      clearError: store.clearError.bind(store),
    }),
    [state, completion, store],
  )

  return (
    <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
  )
}
