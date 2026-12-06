import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { authSessionManager } from './AuthSessionManager.ts'
import type { AuthSessionManager } from './AuthSessionManager.ts'

export type { AuthSessionSnapshot, AuthStatus } from './AuthSessionManager.ts'

type AuthContextValue = ReturnType<typeof authSessionManager.getSnapshot> & {
  isAuthenticated: boolean
  login: typeof authSessionManager.login
  logoutCurrentSession: typeof authSessionManager.logoutCurrentSession
  logoutAllSessions: typeof authSessionManager.logoutAllSessions
  retryRestore: typeof authSessionManager.retryRestore
  revalidateSession: typeof authSessionManager.revalidateSession
  revalidateAfterUncertainLogout: typeof authSessionManager.revalidateAfterUncertainLogout
  continueToSignIn: typeof authSessionManager.continueToSignIn
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({
  children,
  manager = authSessionManager,
}: {
  children: ReactNode
  manager?: AuthSessionManager
}) {
  const snapshot = useSyncExternalStore(
    manager.subscribe,
    manager.getSnapshot,
    manager.getSnapshot,
  )

  useEffect(() => {
    manager.startCrossTabCoordination()
    void manager.restore()
    return () => manager.stopCrossTabCoordination()
  }, [manager])

  const value = useMemo(
    () => ({
      ...snapshot,
      isAuthenticated: snapshot.status === 'authenticated',
      login: manager.login.bind(manager),
      logoutCurrentSession: manager.logoutCurrentSession.bind(manager),
      logoutAllSessions: manager.logoutAllSessions.bind(manager),
      retryRestore: manager.retryRestore.bind(manager),
      revalidateSession: manager.revalidateSession.bind(manager),
      revalidateAfterUncertainLogout: manager.revalidateAfterUncertainLogout.bind(manager),
      continueToSignIn: manager.continueToSignIn.bind(manager),
    }),
    [snapshot, manager],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider.')
  }
  return context
}
