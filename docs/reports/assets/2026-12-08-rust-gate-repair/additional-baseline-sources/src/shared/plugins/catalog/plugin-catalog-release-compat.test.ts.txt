import { describe, expect, it } from 'vitest'
import { pluginCatalogReleaseReadSchema } from './plugin-catalog-release'

const base = {
  version: '1.2.3',
  commit: '0123456789012345678901234567890123456789',
  contentHash: 'a'.repeat(64),
  execution: 'data',
  minimumTavro: '1.2.3'
}

describe('legacy marketplace engine floors', () => {
  it('maps minimumTavro to the current release type', () => {
    expect(pluginCatalogReleaseReadSchema.parse(base)).toMatchObject({ minimumTavro: '1.2.3' })
  })

  it('rejects conflicting current and legacy release floors', () => {
    expect(
      pluginCatalogReleaseReadSchema.safeParse({ ...base, minimumTavro: '2.0.0' }).success
    ).toBe(false)
  })
})
