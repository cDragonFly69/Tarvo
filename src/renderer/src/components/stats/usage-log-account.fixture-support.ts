export function installUsageLogAccountFixtures(): void {
  document.documentElement.dataset.usageLogGoogleAccount = 'current.google@example.com'
  delete document.documentElement.dataset.usageLogAccountFailure
  const runtimeCall = window.api.runtime.call
  Reflect.set(window.api.runtime, 'call', async (request: Parameters<typeof runtimeCall>[0]) => {
    if (request.method !== 'accounts.antigravityList') {
      return runtimeCall(request)
    }
    if (document.documentElement.dataset.usageLogAccountFailure === 'true') {
      throw new Error('Synthetic account read failure')
    }
    return {
      ok: true,
      result: {
        accounts: [],
        activeAccountId: null,
        selectedAccountId: null,
        currentAccount: {
          email: document.documentElement.dataset.usageLogGoogleAccount,
          subject: 'synthetic-google-subject',
          authMethod: 'oauth-personal',
          identityKnown: true
        }
      }
    }
  })
  Reflect.set(window.api, 'ccSwitch', { list: async () => [], accounts: async () => [] })
}
