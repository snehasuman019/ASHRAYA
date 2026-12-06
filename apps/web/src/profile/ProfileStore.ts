import { ApiError } from '../api/client.ts'
import { profileApi } from './profileApi.ts'
import { getProfileErrorMessage } from './profileValidation.ts'
import type {
  ProfileState,
  UserProfilePatchPayload,
  UserProfilePutPayload,
  UserProfileResponse,
} from './types.ts'

export interface ProfileApiClient {
  getMyProfileOrNull(): Promise<UserProfileResponse | null>
  putMyProfile(payload: UserProfilePutPayload): Promise<UserProfileResponse>
  patchMyProfile(payload: UserProfilePatchPayload): Promise<UserProfileResponse>
}

const INITIAL_PROFILE_STATE: ProfileState = {
  status: 'idle',
  profile: null,
  isSaving: false,
  error: null,
  authExpired: false,
}

export class ProfileStore {
  private state: ProfileState = INITIAL_PROFILE_STATE
  private revision = 0
  private loadVersion = 0
  private mutationVersion = 0
  private loadPromise: Promise<ProfileState> | null = null
  private savePromise: Promise<UserProfileResponse | null> | null = null
  private readonly listeners = new Set<() => void>()
  private readonly api: ProfileApiClient

  constructor(api: ProfileApiClient = profileApi) {
    this.api = api
  }

  getSnapshot = (): ProfileState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  reset(): void {
    this.revision += 1
    this.loadVersion += 1
    this.mutationVersion += 1
    this.loadPromise = null
    this.savePromise = null
    this.publish({ ...INITIAL_PROFILE_STATE })
  }

  clearError(): void {
    if (!this.state.error && !this.state.authExpired) return
    this.publish({ ...this.state, error: null, authExpired: false })
  }

  load(options: { force?: boolean } = {}): Promise<ProfileState> {
    if (this.loadPromise) return this.loadPromise
    if (
      !options.force &&
      (this.state.status === 'loaded' || this.state.status === 'missing')
    ) {
      return Promise.resolve(this.state)
    }

    const requestRevision = this.revision
    const requestLoadVersion = ++this.loadVersion
    const requestMutationVersion = this.mutationVersion
    this.publish({
      ...this.state,
      status: 'loading',
      error: null,
      authExpired: false,
    })

    let pending: Promise<ProfileState>
    pending = this.api
      .getMyProfileOrNull()
      .then((profile) => {
        if (
          requestRevision !== this.revision ||
          requestLoadVersion !== this.loadVersion ||
          requestMutationVersion !== this.mutationVersion
        ) {
          return this.state
        }
        return this.publish({
          status: profile ? 'loaded' : 'missing',
          profile,
          isSaving: this.state.isSaving,
          error: null,
          authExpired: false,
        })
      })
      .catch((error: unknown) => {
        if (
          requestRevision !== this.revision ||
          requestLoadVersion !== this.loadVersion ||
          requestMutationVersion !== this.mutationVersion
        ) {
          return this.state
        }
        const isAuthError = error instanceof ApiError && error.status === 401
        return this.publish({
          ...this.state,
          status: 'error',
          error: getProfileErrorMessage(error, 'load'),
          authExpired: isAuthError,
        })
      })
      .finally(() => {
        if (this.loadPromise === pending) this.loadPromise = null
      })

    this.loadPromise = pending
    return pending
  }

  replaceProfile(
    payload: UserProfilePutPayload,
  ): Promise<UserProfileResponse | null> {
    return this.runSave(() => this.api.putMyProfile(payload))
  }

  updateProfile(
    payload: UserProfilePatchPayload,
  ): Promise<UserProfileResponse | null> {
    return this.runSave(() => this.api.patchMyProfile(payload))
  }

  private runSave(
    operation: () => Promise<UserProfileResponse>,
  ): Promise<UserProfileResponse | null> {
    if (this.savePromise) return this.savePromise

    const requestRevision = this.revision
    this.mutationVersion += 1
    // Supersede any in-flight load started before this save so stale reads
    // cannot overwrite newer saved profile state.
    this.loadPromise = null
    this.publish({
      ...this.state,
      isSaving: true,
      error: null,
      authExpired: false,
    })

    let pending: Promise<UserProfileResponse | null>
    pending = operation()
      .then((saved) => {
        if (requestRevision !== this.revision) return null
        this.publish({
          status: 'loaded',
          profile: saved,
          isSaving: false,
          error: null,
          authExpired: false,
        })
        return saved
      })
      .catch((error: unknown) => {
        if (requestRevision !== this.revision) return null
        const isAuthError = error instanceof ApiError && error.status === 401
        const nextStatus =
          this.state.status === 'loading'
            ? this.state.profile
              ? 'loaded'
              : 'error'
            : this.state.status
        this.publish({
          ...this.state,
          status: nextStatus,
          isSaving: false,
          error: getProfileErrorMessage(error, 'save'),
          authExpired: isAuthError,
        })
        throw error
      })
      .finally(() => {
        if (this.savePromise === pending) this.savePromise = null
      })

    this.savePromise = pending
    return pending
  }

  private publish(next: ProfileState): ProfileState {
    this.state = next
    this.listeners.forEach((listener) => listener())
    return next
  }
}
