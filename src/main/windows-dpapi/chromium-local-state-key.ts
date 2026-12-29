import { readFile } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { loadRustInprocessModule } from '../rust-runtime/rust-inprocess-module'
import { rustParseChromiumLocalStateDpapiKey } from '../windows/rust-windows-metadata-client'

export type ChromiumLocalStateKeyRead =
  | { status: 'ok'; wrappedKey: string }
  | { status: 'absent' }
  | { status: 'unreadable' }

/** `unreadable` (file present but unreadable or malformed) is split from `absent` so cookie import can log it. */
export async function readChromiumLocalStateDpapiKey(
  localStatePath: string
): Promise<ChromiumLocalStateKeyRead> {
  let rawJson: string
  try {
    rawJson = await readFile(localStatePath, 'utf-8')
  } catch (err) {
    return isDefinitiveAbsence(err) ? { status: 'absent' } : { status: 'unreadable' }
  }
  await loadRustInprocessModule()
  const parsed = rustParseChromiumLocalStateDpapiKey(rawJson)
  if (parsed.status === 'ok' && parsed.wrappedKey) {
    return { status: 'ok', wrappedKey: parsed.wrappedKey }
  }
  return parsed.status === 'unreadable' ? { status: 'unreadable' } : { status: 'absent' }
}
