import {
  RustMultiplexChannel,
  RUST_MULTIPLEX_MAX_LINE_BYTES,
  RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS,
  type RustMultiplexChannelOptions,
  type RustMultiplexRequestOptions
} from './rust-multiplex-channel'

export { RUST_MULTIPLEX_MAX_LINE_BYTES, RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS }
export type { RustMultiplexChannelOptions, RustMultiplexRequestOptions }

export type RustMultiplexClientOptions = RustMultiplexChannelOptions

const DISPOSE_KILL_TIMEOUT_MS = 1_000

export class RustMultiplexClient {
  private readonly channel: RustMultiplexChannel

  constructor(options: RustMultiplexClientOptions = {}) {
    this.channel = new RustMultiplexChannel(options)
  }

  get pid(): number | null {
    return this.channel.pid
  }

  get pendingRequestCount(): number {
    return this.channel.pendingRequestCount
  }

  request<TResult = unknown>(
    service: string,
    op: string,
    params?: unknown,
    options: RustMultiplexRequestOptions = {}
  ): Promise<TResult> {
    return this.channel.request<TResult>(service, op, params, options)
  }

  async callService<
    TRequest extends object,
    TResponse extends { ok?: boolean; error?: string; code?: string }
  >(service: string, payload: TRequest, options?: RustMultiplexRequestOptions): Promise<TResponse> {
    const result = await this.request<unknown>(service, 'call', payload, options)
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw new Error(`Rust worker (${service}) returned an invalid response`)
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Service response shape is validated by the caller after envelope checks.
    const response = result as TResponse
    if (response.ok === false) {
      const error: Error & { code?: string } = new Error(
        response.error || `Rust worker (${service}) returned error`
      )
      if (typeof response.code === 'string') {
        error.code = response.code
      }
      throw error
    }
    return response
  }

  dispose(): void {
    this.channel.dispose()
  }

  async disposeGracefully(timeoutMs = DISPOSE_KILL_TIMEOUT_MS): Promise<void> {
    await this.channel.disposeGracefully(timeoutMs)
  }
}

export class RustMultiplexServiceWorker<
  TRequest extends object,
  TResponse extends { ok?: boolean; error?: string; code?: string }
> {
  private readonly ownedClient: RustMultiplexClient | null
  private readonly service: string

  constructor(options: { service: string; executable?: string }) {
    this.service = options.service
    this.ownedClient = options.executable
      ? new RustMultiplexClient({ executable: options.executable })
      : null
  }

  request(payload: TRequest, signal?: AbortSignal): Promise<TResponse> {
    const client = this.ownedClient ?? getRustMultiplexClient()
    return client.callService<TRequest, TResponse>(
      this.service,
      payload,
      signal ? { signal } : undefined
    )
  }

  dispose(): void {
    this.ownedClient?.dispose()
  }
}

let sharedClient: RustMultiplexClient | null = null

export function getRustMultiplexClient(): RustMultiplexClient {
  sharedClient ??= new RustMultiplexClient()
  return sharedClient
}

export function disposeRustMultiplexClient(): void {
  const client = sharedClient
  sharedClient = null
  client?.dispose()
}

export async function disposeRustMultiplexClientGracefully(
  timeoutMs = DISPOSE_KILL_TIMEOUT_MS
): Promise<void> {
  const client = sharedClient
  sharedClient = null
  await client?.disposeGracefully(timeoutMs)
}
