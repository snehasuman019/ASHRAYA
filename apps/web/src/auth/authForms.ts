import { ApiError, authApi, type Credentials, type UserResponse } from '../api/client.ts'
import { authSessionManager } from './AuthSessionManager.ts'
import { CrossTabCoordinationUnavailableError } from './AuthTabCoordinator.ts'

export interface AuthFieldErrors {
  email?: string
  password?: string
  confirmPassword?: string
}

function passwordLength(password: string): number {
  return Array.from(password).length
}

function validateEmail(email: string): string | undefined {
  return email.trim() ? undefined : 'Enter your email address.'
}

export function validateLoginFields(email: string, password: string): AuthFieldErrors {
  const errors: AuthFieldErrors = {}
  const emailError = validateEmail(email)
  if (emailError) errors.email = emailError

  const length = passwordLength(password)
  if (length < 1) errors.password = 'Enter your password.'
  else if (length > 128) errors.password = 'Password must be 128 characters or fewer.'
  return errors
}

export function validateRegistrationFields(
  email: string,
  password: string,
  confirmation: string,
): AuthFieldErrors {
  const errors: AuthFieldErrors = {}
  const emailError = validateEmail(email)
  if (emailError) errors.email = emailError

  const length = passwordLength(password)
  if (length < 10) errors.password = 'Use at least 10 characters for your password.'
  else if (length > 128) errors.password = 'Password must be 128 characters or fewer.'
  if (password !== confirmation) {
    errors.confirmPassword = 'Your passwords do not match.'
  }
  return errors
}

export async function loginAndStoreAccessToken(
  credentials: Credentials,
): Promise<void> {
  await authSessionManager.login({
    email: credentials.email.trim(),
    password: credentials.password,
  })
}

export function registerAccount(
  credentials: Credentials,
): Promise<UserResponse> {
  return authApi.register({
    email: credentials.email.trim(),
    password: credentials.password,
  })
}

export function getAuthErrorMessage(error: unknown, flow: 'login' | 'register'): string {
  if (error instanceof CrossTabCoordinationUnavailableError) {
    return error.message
  }
  if (!(error instanceof ApiError)) {
    return 'We could not reach ASHRAYA. Check your connection and try again.'
  }

  if (flow === 'login' && error.status === 401) {
    return 'That email and password combination was not recognized.'
  }
  if (error.status === 403) {
    return 'This account is not currently active. Please contact support.'
  }
  if (flow === 'register' && error.status === 409) {
    return 'An account with this email already exists. Try signing in instead.'
  }
  if (error.status === 422) {
    return flow === 'register'
      ? 'Check your email and password, then try again.'
      : 'Check the information entered and try again.'
  }
  return 'Something went wrong. Please try again in a moment.'
}
