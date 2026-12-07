import { randomUUID } from 'node:crypto'
import { link, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const PORT_FILE = 'workbench-port.json'
const MAX_PORT = 65_535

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
  const port: unknown = JSON.parse(contents)
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > MAX_PORT) {
    throw new Error('The saved Code workspace port is invalid.')
  }
  return port
}

export async function rememberCodeServerOrigin(
  userDataDirectory: string,
  origin: string
): Promise<void> {
  const url = new URL(origin)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.port === '0') {
    throw new Error('The Code workspace requires a loopback origin with an assigned port.')
  }
  const port = Number(url.port)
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
