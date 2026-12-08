const services = new Map<string, () => Promise<void>>()
let closing: Promise<void> | undefined

export function assertTavroToolAdmission(): void {
  if (closing) {
    throw new Error('Tavro tools are shutting down.')
  }
}

export function registerTavroToolShutdown(name: string, stop: () => Promise<void>): void {
  assertTavroToolAdmission()
  services.set(name, stop)
}

export function shutdownTavroTools(): Promise<void> {
  closing ??= Promise.resolve().then(async () => {
    const results = await Promise.allSettled([...services.values()].map(async (stop) => stop()))
    const errors = results
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason)
    if (errors.length) {
      throw new AggregateError(errors, 'Tavro tools could not confirm shutdown.')
    }
  })
  return closing
}
