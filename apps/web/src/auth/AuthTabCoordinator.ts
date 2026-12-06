export type AuthTabEventType = 'login' | 'logout' | 'logout-all'

export interface AuthTabEvent {
  type: AuthTabEventType
  occurredAt: number
}

export interface AuthTabCoordinator {
  withCookieMutationLock<T>(operation: () => Promise<T>): Promise<T>
  subscribe(listener: (event: AuthTabEvent) => void): () => void
  broadcast(type: AuthTabEventType): void
}

export class CrossTabCoordinationUnavailableError extends Error {
  constructor() {
    super('This browser cannot safely coordinate authentication across tabs.')
    this.name = 'CrossTabCoordinationUnavailableError'
  }
}

interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode: 'exclusive' },
    callback: () => Promise<T>,
  ): Promise<T>
}

interface MessageChannelLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  postMessage(message: unknown): void
  close(): void
}

const COOKIE_MUTATION_LOCK = 'ashraya-auth-cookie-mutation-v1'
const AUTH_CHANNEL = 'ashraya-auth-events-v1'
const EVENT_TYPES = new Set<AuthTabEventType>(['login', 'logout', 'logout-all'])

export class BrowserAuthTabCoordinator implements AuthTabCoordinator {
  private readonly getLockManager: () => LockManagerLike | undefined
  private readonly createChannel: () => MessageChannelLike | undefined
  private readonly now: () => number
  private channel: MessageChannelLike | null = null
  private readonly listeners = new Set<(event: AuthTabEvent) => void>()

  constructor(options: {
    getLockManager?: () => LockManagerLike | undefined
    createChannel?: () => MessageChannelLike | undefined
    now?: () => number
  } = {}) {
    this.getLockManager = options.getLockManager ?? (() => {
      if (typeof navigator === 'undefined') return undefined
      return (navigator as Navigator & { locks?: LockManagerLike }).locks
    })
    this.createChannel = options.createChannel ?? (() => {
      if (typeof BroadcastChannel === 'undefined' || typeof window === 'undefined') return undefined
      return new BroadcastChannel(AUTH_CHANNEL)
    })
    this.now = options.now ?? Date.now
  }

  withCookieMutationLock<T>(operation: () => Promise<T>): Promise<T> {
    this.ensureChannel()
    if (!this.channel) {
      return Promise.reject(new CrossTabCoordinationUnavailableError())
    }
    const locks = this.getLockManager()
    if (!locks || typeof locks.request !== 'function') {
      return Promise.reject(new CrossTabCoordinationUnavailableError())
    }
    return locks.request(COOKIE_MUTATION_LOCK, { mode: 'exclusive' }, operation)
  }

  subscribe(listener: (event: AuthTabEvent) => void): () => void {
    this.listeners.add(listener)
    this.ensureChannel()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.closeChannel()
    }
  }

  broadcast(type: AuthTabEventType): void {
    if (!EVENT_TYPES.has(type)) return
    this.ensureChannel()
    try {
      this.channel?.postMessage({ type, occurredAt: this.now() } satisfies AuthTabEvent)
    } catch {
      // Treat closed/unavailable channel posting as best-effort after server state changed.
    }
  }

  private ensureChannel(): void {
    if (this.channel) return
    let channel: MessageChannelLike | undefined
    try {
      channel = this.createChannel()
    } catch {
      channel = undefined
    }
    if (!channel) return
    this.channel = channel
    channel.onmessage = (messageEvent) => {
      const value = messageEvent.data
      if (
        typeof value !== 'object' || value === null ||
        !('type' in value) || !EVENT_TYPES.has(value.type as AuthTabEventType) ||
        !('occurredAt' in value) || typeof value.occurredAt !== 'number' ||
        !Number.isFinite(value.occurredAt) || value.occurredAt < 0 ||
        value.occurredAt > this.now() + 60_000
      ) return

      const event: AuthTabEvent = {
        type: value.type as AuthTabEventType,
        occurredAt: value.occurredAt,
      }
      this.listeners.forEach((currentListener) => currentListener(event))
    }
  }

  private closeChannel(): void {
    if (!this.channel) return
    this.channel.onmessage = null
    try {
      this.channel.close()
    } catch {
      // Ignore already-closed channel cleanup errors.
    }
    this.channel = null
  }
}

export const authTabCoordinator = new BrowserAuthTabCoordinator()
