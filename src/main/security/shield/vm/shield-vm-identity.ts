import { randomBytes, randomUUID } from 'node:crypto'
import { link, readFile, unlink, writeFile, lstat } from 'node:fs/promises'
import { join } from 'node:path'

async function readRegular(path: string) {
  try {
    const info = await lstat(path)
    if (!info.isFile() || info.size > 512) {
      throw new Error('Invalid identity file')
    }
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined
    }
    throw error
  }
}

// Publish complete files without overwriting another launch's winning identity.
async function publish(path: string, value: string) {
  const tmp = `${path}.${randomUUID()}`
  await writeFile(tmp, value, { flag: 'wx', mode: 0o400 })
  try {
    await link(tmp, path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error
    }
  } finally {
    await unlink(tmp)
  }
}

export async function readVmIdentity(profile: string) {
  const json = await readRegular(join(profile, 'vm-identity.json'))
  if (json === undefined) {
    return undefined
  }
  const { hostname, machineId } = JSON.parse(json)
  if (
    typeof hostname !== 'string' ||
    !/^dev-[a-z0-9]{6}$/.test(hostname) ||
    typeof machineId !== 'string' ||
    !/^[a-f0-9]{32}$/.test(machineId)
  ) {
    throw new Error('Invalid VM identity')
  }
  return { hostname, machineId }
}

export async function ensureVmIdentity(profile: string) {
  let identity = await readVmIdentity(profile)
  if (!identity) {
    await publish(
      join(profile, 'vm-identity.json'),
      JSON.stringify({
        hostname: `dev-${randomBytes(3).toString('hex')}`,
        machineId: randomUUID().replaceAll('-', '')
      })
    )
    identity = await readVmIdentity(profile)
  }
  if (!identity) {
    throw new Error('Missing VM identity')
  }
  const path = join(profile, 'machine-id')
  const content = `${identity.machineId}\n`
  if ((await readRegular(path)) === undefined) {
    await publish(path, content)
  }
  if ((await readRegular(path)) !== content) {
    throw new Error('Machine ID mismatch')
  }
  return identity
}
