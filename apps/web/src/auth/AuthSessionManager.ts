import { ApiError, authApi, type Credentials, type UserResponse } from '../api/client.ts'
import { clearAccessToken, setAccessToken } from './accessTokenStore.ts'
import {
  authTabCoordinator,
  CrossTabCoordinationUnavailableError,
  type AuthTabCoordinator,
  type AuthTabEvent,
} from './AuthTabCoordinator.ts'

export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated' | 'logout_uncertain'
export type LogoutAction = 'current' | 'all'

export interface AuthSessionSnapshot {
  status: AuthStatus
  user: UserResponse | null
  notice: string | null
  profileUnavailable: boolean
  uncertainLogout: LogoutAction | null
}

export interface AuthSessionApi {
  bootstrapCsrf(): Promise<string>
  refresh(csrfToken: string): Promise<{ access_token: string }>
  getCurrentUser(): Promise<UserResponse>
  login(credentials: Credentials): Promise<{ access_token: string }>
  logout(): Promise<void>
  logoutAll(): Promise<void>
}

const INITIAL_SNAPSHOT: AuthSessionSnapshot = {
  status: 'initializing',
  user: null,
  notice: null,
  profileUnavailable: false,
  uncertainLogout: null,
}

export class AuthSessionManager {
  private snapshot: AuthSessionSnapshot = INITIAL_SNAPSHOT
  private restorePromise: Promise<AuthSessionSnapshot> | null = null
  private logoutPromise: Promise<void> | null = null
  private revision = 0
  private lastLocalAuthChangeAt = 0
  private activeCookieMutationAt: number | null = null
  private stopTabSubscription: (() => void) | null = null
  private readonly listeners = new Set<() => void>()
  private readonly api: AuthSessionApi
  private readonly coordinator: AuthTabCoordinator
  private readonly writeAccessToken: (token: string | null) => void

  constructor(
    api: AuthSessionApi = authApi,
    writeAccessToken: (token: string | null) => void = (token) => {
      if (token) setAccessToken(token)
      else clearAccessToken()
    },
    coordinator: AuthTabCoordinator = authTabCoordinator,
  ) {
    this.api = api
    this.writeAccessToken = writeAccessToken
    this.coordinator = coordinator
  }

  getSnapshot = (): AuthSessionSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  startCrossTabCoordination(): void {
    if (this.stopTabSubscription) return
    this.stopTabSubscription = this.coordinator.subscribe((event) => this.receiveTabEvent(event))
  }

  stopCrossTabCoordination(): void {
    this.stopTabSubscription?.()
    this.stopTabSubscription = null
  }

  restore(): Promise<AuthSessionSnapshot> {
    if (this.restorePromise) return this.restorePromise
    if (this.snapshot.status !== 'initializing') return Promise.resolve(this.snapshot)
    return this.startRestore(this.revision)
  }

  retryRestore(): Promise<AuthSessionSnapshot> {
    if (this.restorePromise) return this.restorePromise
    if (this.logoutPromise) return Promise.resolve(this.snapshot)
    if (this.snapshot.status === 'authenticated') return Promise.resolve(this.snapshot)
    const revision = ++this.revision
    this.publish({ ...INITIAL_SNAPSHOT })
    return this.startRestore(revision)
  }

  revalidateSession(): Promise<AuthSessionSnapshot> {
    if (this.snapshot.status === 'logout_uncertain') {
      return this.revalidateAfterUncertainLogout()
    }
    if (this.restorePromise) return this.restorePromise
    if (this.logoutPromise) return Promise.resolve(this.snapshot)
    const previousAuthenticatedSnapshot =
      this.snapshot.status === 'authenticated' ? this.snapshot : null
    const revision = ++this.revision
    this.writeAccessToken(null)
    if (!previousAuthenticatedSnapshot) {
      this.publish({ ...INITIAL_SNAPSHOT })
    }
    return this.startRestore(revision, null, previousAuthenticatedSnapshot)
  }

  async login(credentials: Credentials): Promise<void> {
    const revision = ++this.revision
    const tokenResponse = await this.coordinator.withCookieMutationLock(async () => {
      this.ensureCurrent(revision)
      this.activeCookieMutationAt = Date.now()
      try {
        const response = await this.api.login({
          email: credentials.email.trim(),
          password: credentials.password,
        })
        this.ensureCurrent(revision)
        this.lastLocalAuthChangeAt = Date.now()
        this.coordinator.broadcast('login')
        return response
      } finally {
        this.activeCookieMutationAt = null
      }
    })
    this.ensureCurrent(revision)
    this.writeAccessToken(tokenResponse.access_token)

    let user: UserResponse | null
    let profileUnavailable = false
    try {
      user = await this.api.getCurrentUser()
    } catch (error) {
      this.ensureCurrent(revision)
      if (this.isAuthenticationFailure(error)) {
        this.writeAccessToken(null)
        throw error
      }
      user = null
      profileUnavailable = true
    }

    this.ensureCurrent(revision)
    this.publish({
      status: 'authenticated',
      user,
      notice: null,
      profileUnavailable,
      uncertainLogout: null,
    })
  }

  logoutCurrentSession(): Promise<void> {
    return this.logout('current')
  }

  logoutAllSessions(): Promise<void> {
    return this.logout('all')
  }

  revalidateAfterUncertainLogout(): Promise<AuthSessionSnapshot> {
    if (this.restorePromise) return this.restorePromise
    if (this.logoutPromise) return Promise.resolve(this.snapshot)
    const action = this.snapshot.status === 'logout_uncertain'
      ? this.snapshot.uncertainLogout
      : null
    if (!action) return this.retryRestore()
    const revision = ++this.revision
    this.publish({ ...INITIAL_SNAPSHOT })
    return this.startRestore(revision, action)
  }

  continueToSignIn(): void {
    ++this.revision
    this.lastLocalAuthChangeAt = Date.now()
    this.writeAccessToken(null)
    this.publish({
      status: 'unauthenticated',
      user: null,
      notice: 'Sign-out could not be confirmed. Sign in to continue.',
      profileUnavailable: false,
      uncertainLogout: null,
    })
  }

  private startRestore(
    revision: number,
    preserveUncertainLogout: LogoutAction | null = null,
    previousAuthenticatedSnapshot: AuthSessionSnapshot | null = null,
  ): Promise<AuthSessionSnapshot> {
    if (this.restorePromise) return this.restorePromise

    let operation: Promise<AuthSessionSnapshot>
    operation = this.restoreFromCookie(
      revision,
      preserveUncertainLogout,
      previousAuthenticatedSnapshot,
    )
      .finally(() => {
        if (this.restorePromise === operation) this.restorePromise = null
      })
    this.restorePromise = operation
    return operation
  }

  private async restoreFromCookie(
    revision: number,
    preserveUncertainLogout: LogoutAction | null,
    previousAuthenticatedSnapshot: AuthSessionSnapshot | null = null,
  ): Promise<AuthSessionSnapshot> {
    try {
      const tokenResponse = await this.coordinator.withCookieMutationLock(async () => {
        this.ensureCurrent(revision)
        if (!previousAuthenticatedSnapshot && this.snapshot.status === 'authenticated') {
          throw new Error('Authentication operation was superseded.')
        }
        const csrfProof = await this.api.bootstrapCsrf()
        this.ensureCurrent(revision)
        return this.api.refresh(csrfProof)
      })
      this.ensureCurrent(revision)
      this.writeAccessToken(tokenResponse.access_token)

      let user: UserResponse | null
      let profileUnavailable = false
      try {
        user = await this.api.getCurrentUser()
      } catch (error) {
        this.ensureCurrent(revision)
        const shouldRejectSession = previousAuthenticatedSnapshot
          ? this.isSessionExpirationError(error)
          : this.isAuthenticationFailure(error)
        if (shouldRejectSession) {
          this.writeAccessToken(null)
          throw error
        }
        user = null
        profileUnavailable = true
      }

      this.ensureCurrent(revision)
      return this.publish({
        status: 'authenticated',
        user,
        notice: null,
        profileUnavailable,
        uncertainLogout: null,
      })
    } catch (error) {
      if (revision !== this.revision) return this.snapshot
      if (preserveUncertainLogout && !this.isSessionExpirationError(error)) {
        return this.publish({
          status: 'logout_uncertain',
          user: null,
          notice: 'We could not recheck your session. Choose whether to try again or continue to sign-in.',
          profileUnavailable: false,
          uncertainLogout: preserveUncertainLogout,
        })
      }
      const isSessionExpired = this.isSessionExpirationError(error)
      if (previousAuthenticatedSnapshot && !isSessionExpired) {
        const isForbidden = error instanceof ApiError && error.status === 403
        return this.publish({
          ...previousAuthenticatedSnapshot,
          notice: isForbidden
            ? 'Session revalidation was rejected by the server. Please try again or sign in again.'
            : 'We could not recheck your session right now. Check your connection and try again.',
        })
      }
      this.writeAccessToken(null)
      return this.publish({
        status: 'unauthenticated',
        user: null,
        notice: isSessionExpired
          ? previousAuthenticatedSnapshot
            ? 'Your session has expired. Please sign in to continue.'
            : null
          : 'We could not restore your saved session. Please sign in to continue.',
        profileUnavailable: false,
        uncertainLogout: null,
      })
    }
  }

  private logout(action: LogoutAction): Promise<void> {
    if (this.logoutPromise) return this.logoutPromise
    const revision = ++this.revision
    const request = this.coordinator.withCookieMutationLock(async () => {
      this.ensureCurrent(revision)
      this.activeCookieMutationAt = Date.now()
      try {
        if (action === 'current') await this.api.logout()
        else await this.api.logoutAll()
        this.ensureCurrent(revision)
        this.lastLocalAuthChangeAt = Date.now()
        this.coordinator.broadcast(action === 'current' ? 'logout' : 'logout-all')
      } finally {
        this.activeCookieMutationAt = null
      }
    })
    let operation: Promise<void>
    operation = request
      .then(() => {
        if (revision !== this.revision) return
        this.writeAccessToken(null)
        this.publish({
          status: 'unauthenticated',
          user: null,
          notice: action === 'current'
            ? 'You have signed out of this device.'
            : 'You have signed out on all devices.',
          profileUnavailable: false,
          uncertainLogout: null,
        })
      })
      .catch((error: unknown) => {
        if (revision === this.revision && !(error instanceof CrossTabCoordinationUnavailableError)) {
          this.publish({
            status: 'logout_uncertain',
            user: null,
            notice: 'We could not confirm sign-out. Recheck your session or continue to sign-in.',
            profileUnavailable: false,
            uncertainLogout: action,
          })
        }
        throw error
      })
      .finally(() => {
        if (this.logoutPromise === operation) this.logoutPromise = null
      })
    this.logoutPromise = operation
    return operation
  }

  private receiveTabEvent(event: AuthTabEvent): void {
    if (
      event.occurredAt < this.lastLocalAuthChangeAt ||
      (this.activeCookieMutationAt !== null && event.occurredAt < this.activeCookieMutationAt)
    ) {
      return
    }
    this.lastLocalAuthChangeAt = event.occurredAt
    ++this.revision
    this.writeAccessToken(null)
    const notice = event.type === 'login'
      ? 'Your sign-in changed in another tab. Recheck your session to continue.'
      : event.type === 'logout-all'
        ? 'You signed out on all devices in another tab. Your account details are hidden.'
        : 'You signed out in another tab. Your account details are hidden.'
    this.publish({
      status: 'unauthenticated',
      user: null,
      notice,
      profileUnavailable: false,
      uncertainLogout: null,
    })
  }

  private ensureCurrent(revision: number): void {
    if (revision !== this.revision) {
      throw new Error('Authentication operation was superseded.')
    }
  }

  private isSessionExpirationError(error: unknown): boolean {
    return error instanceof ApiError && error.status === 401
  }

  private isAuthenticationFailure(error: unknown): boolean {
    return error instanceof ApiError && (error.status === 401 || error.status === 403)
  }

  private publish(snapshot: AuthSessionSnapshot): AuthSessionSnapshot {
    this.snapshot = snapshot
    this.listeners.forEach((listener) => listener())
    return snapshot
  }
}

export const authSessionManager = new AuthSessionManager()
