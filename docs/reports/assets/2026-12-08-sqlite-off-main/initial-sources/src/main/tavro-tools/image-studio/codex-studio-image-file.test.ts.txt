import { mkdir, mkdtemp, realpath, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { readCodexStudioImage } from './codex-studio-image-file'

const THREAD_ID = 'fba3feee-fce5-4b28-b0e4-4d8873872348'
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM/0AAAAASUVORK5CYII=',
  'base64'
)

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'studio-image-path-')))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'account')
  const sharedHome = join(root, 'system')
  const ownImages = join(home, 'generated_images')
  const path = join(ownImages, THREAD_ID, 'image.png')
  await mkdir(join(ownImages, THREAD_ID), { recursive: true })
  await mkdir(sharedHome)
  await writeFile(path, PNG)
  return { root, home, sharedHome, ownImages, path, threadId: THREAD_ID, since: Date.now() - 2000 }
}

test('reads a fresh image from its account and thread', async () => {
  const input = await fixture()
  await expect(readCodexStudioImage(input)).resolves.toEqual({ mime: 'image/png', bytes: PNG })
})

test.each(['account', 'canonical'] as const)(
  'reads the %s receipt after the history service links images to the system store',
  async (spelling) => {
    const input = await fixture()
    const sharedImages = join(input.sharedHome, 'generated_images')
    await rename(input.ownImages, sharedImages)
    await symlink(sharedImages, input.ownImages, 'junction')
    const path = spelling === 'account' ? input.path : join(sharedImages, THREAD_ID, 'image.png')
    await expect(readCodexStudioImage({ ...input, path })).resolves.toEqual({
      mime: 'image/png',
      bytes: PNG
    })
  }
)

test('rejects a linked image store when sharing is not authorized', async () => {
  const input = await fixture()
  const sharedImages = join(input.sharedHome, 'generated_images')
  await rename(input.ownImages, sharedImages)
  await symlink(sharedImages, input.ownImages, 'junction')
  await expect(readCodexStudioImage({ ...input, sharedHome: undefined })).rejects.toThrow(
    '不属于本次'
  )
})

test.each(['account', 'system'] as const)(
  'rejects a %s image root linked outside the known store',
  async (source) => {
    const input = await fixture()
    const outside = join(input.root, 'unrelated')
    await rename(input.ownImages, outside)
    const sharedImages = join(input.sharedHome, 'generated_images')
    if (source === 'system') {
      await symlink(outside, sharedImages, 'junction')
    }
    await symlink(source === 'system' ? sharedImages : outside, input.ownImages, 'junction')
    await expect(readCodexStudioImage(input)).rejects.toThrow('不属于本次')
  }
)

test('rejects a thread directory redirected to another thread', async () => {
  const input = await fixture()
  const directory = join(input.ownImages, THREAD_ID)
  const other = join(input.ownImages, 'another-thread')
  await rename(directory, other)
  await symlink(other, directory, 'junction')
  await expect(readCodexStudioImage(input)).rejects.toThrow('不属于本次')
})

test('rejects a receipt from another thread even inside the authorized store', async () => {
  const input = await fixture()
  const other = join(input.ownImages, 'another-thread')
  await mkdir(other)
  await writeFile(join(other, 'image.png'), PNG)
  await expect(readCodexStudioImage({ ...input, path: join(other, 'image.png') })).rejects.toThrow(
    '不属于本次'
  )
})

test('rejects a file symlink and an image created before this run', async () => {
  const input = await fixture()
  const linked = join(input.ownImages, THREAD_ID, 'linked.png')
  await symlink(input.path, linked)
  await expect(readCodexStudioImage({ ...input, path: linked })).rejects.toThrow()
  await utimes(input.path, new Date(0), new Date(0))
  await expect(readCodexStudioImage(input)).rejects.toThrow('生成时间无法核实')
})
