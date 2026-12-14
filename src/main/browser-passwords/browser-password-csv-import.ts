import { rustParseBrowserPasswordCsv } from './rust-password-vault-client'

export type BrowserPasswordCsvRow = {
  url: string
  username: string
  password: string
  note: string
  name: string
}

export type BrowserPasswordCsvParseError = 'too-large' | 'too-many-rows' | 'missing-columns'

export type BrowserPasswordCsvParseResult = {
  rows: BrowserPasswordCsvRow[]
  /** Rows over a field-length limit. URL and password validity is judged by the store on import. */
  invalid: number
  error?: BrowserPasswordCsvParseError
}

export const BROWSER_PASSWORD_CSV_MAX_BYTES = 1024 * 1024
export const BROWSER_PASSWORD_CSV_MAX_ROWS = 3000

export function parseBrowserPasswordCsv(text: string): BrowserPasswordCsvParseResult {
  return rustParseBrowserPasswordCsv(text)
}
