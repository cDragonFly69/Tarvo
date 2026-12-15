import { randomUUID } from 'node:crypto'
import { link, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  rustValidateCodeServerOrigin,
  rustValidateCodeServerPortJson
} from './rust-code-workbench-client'

const PORT_FILE = 'workbench-port.json'

export async function readCodeServerPort(userDataDirectory: string): Promise<number> {
  let contents: string
  try {
    contents = await readFile(join(userDataDirectory, PORT_FILE), 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return 0
    }
    throw error
  }
  return rustValidateCodeServerPortJson(contents)
}

export async function rememberCodeServerOrigin(
  userDataDirectory: string,
  origin: string
): Promise<void> {
  const port = rustValidateCodeServerOrigin(origin)
  const target = join(userDataDirectory, PORT_FILE)
  const temporary = `${target}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${port}\n`, { flag: 'wx', mode: 0o600 })
    try {
      // Publish complete bytes without replacing another window's established origin.
      await link(temporary, target)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
        throw error
      }
      if ((await readCodeServerPort(userDataDirectory)) !== port) {
        throw new Error('Another Code window established this workspace address. Reopen Code.')
      }
    }
  } finally {
    await rm(temporary, { force: true })
  }
}
