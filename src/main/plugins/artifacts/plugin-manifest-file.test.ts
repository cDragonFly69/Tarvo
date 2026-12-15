import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { readPluginManifestText } from './plugin-manifest-file'
import { hashPluginTree } from './plugin-content-hash'

const ORIGINAL_RUST_PATH = process.env.TAVRO_RUST_RUNTIME_PATH
const roots: string[] = []

beforeAll(() => {
  if (!process.env.TAVRO_RUST_RUNTIME_PATH) {
    process.env.TAVRO_RUST_RUNTIME_PATH = resolve(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
    )
  }
})

afterAll(() => {
  if (ORIGINAL_RUST_PATH === undefined) {
    delete process.env.TAVRO_RUST_RUNTIME_PATH
  } else {
    process.env.TAVRO_RUST_RUNTIME_PATH = ORIGINAL_RUST_PATH
  }
})

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'tavro-plugin-manifest-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('plugin manifest filename migration', () => {
  it('reads a legacy manifest and keeps its historical content digest', async () => {
    const root = await tempRoot()
    await writeFile(join(root, 'orca-plugin.json'), '{}\n')

    await expect(readPluginManifestText(root)).resolves.toBe('{}\n')
    await expect(hashPluginTree(root)).resolves.toMatchObject({
      ok: true,
      hash: 'cae2d1a158d2687ebdd41bb40664576c56954be09e26ddc8d51d627959b97ca5'
    })
  })

  it('prefers identical files under the Tavro name', async () => {
    const root = await tempRoot()
    await Promise.all([
      writeFile(join(root, 'tavro-plugin.json'), '{}\n'),
      writeFile(join(root, 'orca-plugin.json'), '{}\n')
    ])

    await expect(readPluginManifestText(root)).resolves.toBe('{}\n')
    await expect(hashPluginTree(root)).resolves.toMatchObject({ ok: true })
  })

  it('rejects conflicting current and legacy manifests', async () => {
    const root = await tempRoot()
    await Promise.all([
      writeFile(join(root, 'tavro-plugin.json'), '{"engines":{"tavro":">=1.0.0"}}'),
      writeFile(join(root, 'orca-plugin.json'), '{"engines":{"orca":">=1.0.0"}}')
    ])

    await expect(readPluginManifestText(root)).rejects.toThrow('exist with different contents')
    await expect(hashPluginTree(root)).resolves.toMatchObject({ ok: false })
  })
})
