type Listener = () => void

let accessToken: string | null = null
const listeners = new Set<Listener>()

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token && token.length > 0 ? token : null
  listeners.forEach((listener) => listener())
}

export function clearAccessToken(): void {
  setAccessToken(null)
}

export function subscribeToAccessToken(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
