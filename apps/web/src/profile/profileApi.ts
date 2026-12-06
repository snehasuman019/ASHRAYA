import { ApiError, apiRequest } from '../api/client.ts'
import type {
  UserProfilePatchPayload,
  UserProfilePutPayload,
  UserProfileResponse,
} from './types.ts'

export const profileApi = {
  getMyProfile(): Promise<UserProfileResponse> {
    return apiRequest<UserProfileResponse>('/profiles/me', {
      method: 'GET',
    })
  },

  async getMyProfileOrNull(): Promise<UserProfileResponse | null> {
    try {
      return await this.getMyProfile()
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return null
      }
      throw error
    }
  },

  putMyProfile(payload: UserProfilePutPayload): Promise<UserProfileResponse> {
    return apiRequest<UserProfileResponse>('/profiles/me', {
      method: 'PUT',
      body: payload,
    })
  },

  patchMyProfile(
    payload: UserProfilePatchPayload,
  ): Promise<UserProfileResponse> {
    return apiRequest<UserProfileResponse>('/profiles/me', {
      method: 'PATCH',
      body: payload,
    })
  },
}
