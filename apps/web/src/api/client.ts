import { getAccessToken } from '../auth/accessTokenStore.ts'

const LOCAL_API_BASE_URL = 'http://localhost:8001/api/v1'

export function resolveApiBaseUrl(
  configuredApiBaseUrl?: string,
  production = import.meta.env?.PROD ?? false,
): string {
  const candidate = configuredApiBaseUrl ?? LOCAL_API_BASE_URL
  if (
    !candidate ||
    candidate !== candidate.trim() ||
    /[\u0000-\u0020\u007f?#\\]/.test(candidate) ||
    !/^https?:\/\//i.test(candidate)
  ) {
    throw new Error('VITE_API_BASE_URL must be a valid HTTPS API URL.')
  }

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new Error('VITE_API_BASE_URL must be a valid HTTPS API URL.')
  }

  const authority = candidate.slice(candidate.indexOf('//') + 2).split('/')[0]

  const localDevelopmentHttp =
    !production && parsed.protocol === 'http:' && parsed.hostname.toLowerCase() === 'localhost'
  if (
    (parsed.protocol !== 'https:' && !localDevelopmentHttp) ||
    authority.includes('@') ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !parsed.hostname ||
    !['/api/v1', '/api/v1/'].includes(parsed.pathname)
  ) {
    throw new Error(
      production
        ? 'Production VITE_API_BASE_URL must use HTTPS and end with /api/v1.'
        : 'VITE_API_BASE_URL must use HTTPS, or localhost HTTP, and end with /api/v1.',
    )
  }

  return `${parsed.origin}/api/v1`
}

export const API_BASE_URL = resolveApiBaseUrl(
  import.meta.env?.VITE_API_BASE_URL,
)

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
}

export interface UserResponse {
  id: string
  email: string
  is_active: boolean
  is_verified: boolean
  created_at: string
  updated_at: string
}

export interface Credentials {
  email: string
  password: string
}

export class ApiError extends Error {
  readonly status: number
  readonly detail?: string

  constructor(status: number, message: string, detail?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

export interface ApiRequestOptions
  extends Omit<RequestInit, 'body' | 'credentials'> {
  body?: unknown
  authenticated?: boolean
}

async function fetchApi(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const { body, headers: suppliedHeaders, authenticated = true, ...init } = options
  const headers = new Headers(suppliedHeaders)

  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (authenticated) {
    const accessToken = getAccessToken()
    if (accessToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${accessToken}`)
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (!response.ok) {
    let detail: string | undefined
    try {
      const errorBody: unknown = await response.json()
      if (
        typeof errorBody === 'object' &&
        errorBody !== null &&
        'detail' in errorBody &&
        typeof errorBody.detail === 'string'
      ) {
        detail = errorBody.detail
      }
    } catch {
      // Keep non-JSON and validation-error bodies out of surfaced error text.
    }
    throw new ApiError(
      response.status,
      detail ?? `API request failed with status ${response.status}.`,
      detail,
    )
  }

  return response
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const response = await fetchApi(path, options)
  if (response.status === 204) {
    return undefined as T
  }

  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError(response.status, 'The API returned an invalid response.')
  }
}

export const authApi = {
  register(credentials: Credentials): Promise<UserResponse> {
    return apiRequest<UserResponse>('/auth/register', {
      method: 'POST',
      body: credentials,
      authenticated: false,
    })
  },

  login(credentials: Credentials): Promise<TokenResponse> {
    return apiRequest<TokenResponse>('/auth/login', {
      method: 'POST',
      body: credentials,
      authenticated: false,
    })
  },

  async bootstrapCsrf(): Promise<string> {
    const response = await fetchApi('/auth/csrf', {
      method: 'GET',
      authenticated: false,
    })
    const csrfToken = response.headers.get('X-CSRF-Token')
    if (!csrfToken) {
      throw new ApiError(response.status, 'The API did not provide a CSRF token.')
    }
    return csrfToken
  },

  refresh(csrfToken: string): Promise<TokenResponse> {
    return apiRequest<TokenResponse>('/auth/refresh', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      authenticated: false,
    })
  },

  getCurrentUser(): Promise<UserResponse> {
    return apiRequest<UserResponse>('/users/me', { method: 'GET' })
  },

  logout(): Promise<void> {
    return apiRequest<void>('/auth/logout', { method: 'POST' })
  },

  logoutAll(): Promise<void> {
    return apiRequest<void>('/auth/logout-all', { method: 'POST' })
  },
}
