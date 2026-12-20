import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseStored, entryOf } from '../bots/bot-tool-credential-envelope'
import type { BotToolServer } from '../../shared/bot-tools'
import { botToolCredentialsPath, fingerprintsOf } from '../bots/bot-tool-credentials'

export async function readEditorCredential(folder: string, server: BotToolServer) {
  const id = 'url' in server ? server.credential : undefined
  if (!id) {
    return { fingerprint: '[]', headers: [] }
  }
  let text: string | null
  try {
    text = await readFile(botToolCredentialsPath(folder), 'utf8')
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error
    }
    text = null
  }
  const store = parseStored(folder, text)
  const fingerprint = JSON.stringify([...fingerprintsOf(store, new Set([id]))()])
  const entry = entryOf(store, id)
  return { fingerprint, headers: entry && entry.kind !== 'oauth' ? Object.keys(entry.headers) : [] }
}

export function versionOf(server: BotToolServer, fingerprint: string): string {
  return createHash('sha256').update(JSON.stringify(server)).update(fingerprint).digest('hex')
}
