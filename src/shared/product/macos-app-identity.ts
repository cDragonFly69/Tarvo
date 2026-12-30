import productIdentity from './product-identity.json'

export const MACOS_PRODUCT_BUNDLE_ID = productIdentity.compatibility.macBundleId

const MACOS_TCC_RESPONSIBLE_IDENTIFIERS = new Set([
  MACOS_PRODUCT_BUNDLE_ID,
  `${MACOS_PRODUCT_BUNDLE_ID}.helper`,
  `${MACOS_PRODUCT_BUNDLE_ID}.dev`,
  `${MACOS_PRODUCT_BUNDLE_ID}.dev.helper`
])

export function isMacProductPreferencesDomain(domain: string): boolean {
  return domain === MACOS_PRODUCT_BUNDLE_ID || domain.startsWith(`${MACOS_PRODUCT_BUNDLE_ID}.`)
}

export function isMacTccResponsibleIdentifier(identifier: string): boolean {
  return MACOS_TCC_RESPONSIBLE_IDENTIFIERS.has(identifier)
}
