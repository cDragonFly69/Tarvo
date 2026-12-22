import { useSyncExternalStore } from 'react'
import {
  getEmptyCustomModelPricingSnapshot,
  readCustomModelPricing,
  subscribeCustomModelPricing,
  type CustomModelPricingMap
} from '../../../../../shared/agent-usage/session-pricing/custom-model-pricing-storage'

/**
 * Subscribes to custom model pricing overrides with a referentially stable snapshot.
 */
export function useCustomModelPricing(): CustomModelPricingMap {
  return useSyncExternalStore(
    subscribeCustomModelPricing,
    readCustomModelPricing,
    getEmptyCustomModelPricingSnapshot
  )
}
