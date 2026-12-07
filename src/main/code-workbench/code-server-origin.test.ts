import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { readCodeServerPort, rememberCodeServerOrigin } from './code-server-origin'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

async function profile(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), 'code-origin-test-'))
  directories.push(path)
  return path
}

it('keeps one persistent origin under concurrent first opens and isolates another project', async () => {
  const first = await profile()
  expect(await readCodeServerPort(first)).toBe(0)
  const results = await Promise.allSettled([
    rememberCodeServerOrigin(first, 'http://127.0.0.1:32101'),
    rememberCodeServerOrigin(first, 'http://127.0.0.1:32102')
  ])
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  const port = await readCodeServerPort(first)
  expect([32101, 32102]).toContain(port)
  const contents = await readFile(join(first, 'workbench-port.json'), 'utf8')
  await rememberCodeServerOrigin(first, `http://127.0.0.1:${port}`)
  expect(await readFile(join(first, 'workbench-port.json'), 'utf8')).toBe(contents)
  expect(await readdir(first)).toEqual(['workbench-port.json'])
  const second = await profile()
  expect(await readCodeServerPort(second)).toBe(0)
  await rememberCodeServerOrigin(second, 'http://127.0.0.1:32103')
  expect(await readCodeServerPort(first)).toBe(port)
  expect(await readCodeServerPort(second)).toBe(32103)
})

it('fails closed on damaged state and non-loopback origins without replacing the saved identity', async () => {
  const directory = await profile()
  const target = join(directory, 'workbench-port.json')
  for (const value of ['{', '0', '65536', '3.5', '"32101"']) {
    await writeFile(target, value)
    await expect(readCodeServerPort(directory)).rejects.toThrow()
    await expect(rememberCodeServerOrigin(directory, 'http://127.0.0.1:32101')).rejects.toThrow()
    expect(await readFile(target, 'utf8')).toBe(value)
  }
  for (const origin of ['http://example.com:32101', 'http://127.0.0.1:0']) {
    await expect(rememberCodeServerOrigin(directory, origin)).rejects.toThrow('loopback')
  }
})
