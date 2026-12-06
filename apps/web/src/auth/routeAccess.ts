import type { AuthStatus } from './AuthSessionManager.ts'

export type AppPath = '/' | '/login' | '/register' | '/account'

export type AppRoute =
  | { kind: 'initializing' }
  | { kind: 'landing' }
  | { kind: 'login' }
  | { kind: 'register' }
  | { kind: 'authenticated' }
  | { kind: 'logout-uncertain' }
  | { kind: 'redirect'; to: '/login' | '/account' }

export function resolveAppRoute(path: string, status: AuthStatus): AppRoute {
  if (status === 'initializing') return { kind: 'initializing' }
  if (status === 'logout_uncertain') return { kind: 'logout-uncertain' }

  if (path === '/account') {
    return status === 'authenticated'
      ? { kind: 'authenticated' }
      : { kind: 'redirect', to: '/login' }
  }

  if (path === '/login' && status === 'authenticated') {
    return { kind: 'redirect', to: '/account' }
  }

  if (path === '/login') return { kind: 'login' }
  if (path === '/register') return { kind: 'register' }
  return { kind: 'landing' }
}
