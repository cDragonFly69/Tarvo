import { backendUsageTransport } from '../../usage/backend-port-client'
import { createUsageProviderApi } from '../../usage/usage-provider-api'

export const antigravityUsageApi = createUsageProviderApi(backendUsageTransport, 'antigravityUsage')
