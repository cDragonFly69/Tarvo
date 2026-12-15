import { RustMultiplexServiceWorker } from '../../../rust-runtime/rust-multiplex-client'

export class RustFileIoWorker<
  TRequest extends object,
  TResponse extends { ok?: boolean; error?: string; code?: string }
> {
  private readonly worker: RustMultiplexServiceWorker<TRequest, TResponse>

  constructor(executableOverride?: string) {
    this.worker = new RustMultiplexServiceWorker<TRequest, TResponse>({
      service: 'workspace-file-io',
      ...(executableOverride ? { executable: executableOverride } : {})
    })
  }

  request(payload: TRequest): Promise<TResponse> {
    return this.worker.request(payload)
  }

  dispose(): void {
    this.worker.dispose()
  }
}
