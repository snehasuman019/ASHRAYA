import type { AuthStatus } from './AuthSessionManager.ts'

export type AppPath =
  | '/'
  | '/login'
  | '/register'
  | '/account'
  | '/onboarding'
  | '/profile'

export type AppRoute =
  | { kind: 'initializing' }
  | { kind: 'landing' }
  | { kind: 'login' }
  | { kind: 'register' }
  | { kind: 'authenticated' }
  | { kind: 'onboarding' }
  | { kind: 'profile' }
  | { kind: 'logout-uncertain' }
  | { kind: 'redirect'; to: '/login' | '/account' }

export function parseAppPath(pathname: string): AppPath {
  if (
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/account' ||
    pathname === '/onboarding' ||
    pathname === '/profile'
  ) {
    return pathname
  }
  return '/'
}

export function resolveAppRoute(path: string, status: AuthStatus): AppRoute {
  if (status === 'initializing') return { kind: 'initializing' }
  if (status === 'logout_uncertain') return { kind: 'logout-uncertain' }

  if (path === '/account') {
    return status === 'authenticated'
      ? { kind: 'authenticated' }
      : { kind: 'redirect', to: '/login' }
  }

  if (path === '/onboarding') {
    return status === 'authenticated'
      ? { kind: 'onboarding' }
      : { kind: 'redirect', to: '/login' }
  }

  if (path === '/profile') {
    return status === 'authenticated'
      ? { kind: 'profile' }
      : { kind: 'redirect', to: '/login' }
  }

  if (path === '/login' && status === 'authenticated') {
    return { kind: 'redirect', to: '/account' }
  }

  if (path === '/login') return { kind: 'login' }
  if (path === '/register') return { kind: 'register' }
  return { kind: 'landing' }
}
