import { describe, expect, it } from 'vitest'
import {
  MACOS_PRODUCT_BUNDLE_ID,
  isMacProductPreferencesDomain,
  isMacTccResponsibleIdentifier
} from './macos-app-identity'

describe('macOS product bundle identity', () => {
  it('uses its own bundle identity', () => {
    expect(MACOS_PRODUCT_BUNDLE_ID).toBe('com.stablyai.tavro')
  })

  it('never treats Orca preferences as its own', () => {
    expect(isMacProductPreferencesDomain('com.stablyai.tavro')).toBe(true)
    expect(isMacProductPreferencesDomain('com.stablyai.tavro.helper')).toBe(true)
    expect(isMacProductPreferencesDomain('com.stablyai.orca')).toBe(false)
    expect(isMacProductPreferencesDomain('com.stablyai.tavro-copy')).toBe(false)
    expect(isMacProductPreferencesDomain('com.github.Electron')).toBe(false)
  })

  it('tracks TCC prompts from Tavro app and development identities only', () => {
    expect(isMacTccResponsibleIdentifier('com.stablyai.tavro')).toBe(true)
    expect(isMacTccResponsibleIdentifier('com.stablyai.tavro.helper')).toBe(true)
    expect(isMacTccResponsibleIdentifier('com.stablyai.tavro.dev.helper')).toBe(true)
    expect(isMacTccResponsibleIdentifier('com.stablyai.orca.dev.helper')).toBe(false)
    expect(isMacTccResponsibleIdentifier('com.example.other-app')).toBe(false)
  })
})
