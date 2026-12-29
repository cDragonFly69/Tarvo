import { createUsageEventAggregation } from '../usage/rollups/usage-event-aggregation'
import type { MuseUsageAttributedEvent, MuseUsageMetric } from './types'

export const museUsageAggregation = createUsageEventAggregation<
  Omit<MuseUsageAttributedEvent, 'eventKey' | 'cwd'>,
  MuseUsageMetric
>({
  metric: { empty: () => ({}), fromEvent: () => ({}), fold: () => {} },
  cloneSessionForMerge: (session) => ({
    ...session,
    locationBreakdown: session.locationBreakdown.map((entry) => ({ ...entry })),
    modelBreakdown: session.modelBreakdown.map((entry) => ({ ...entry })),
    locationModelBreakdown: session.locationModelBreakdown.map((entry) => ({ ...entry }))
  })
})
