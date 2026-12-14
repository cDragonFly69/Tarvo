import { afterEach, expect, it, vi } from 'vitest'

const releaseNetwork = vi.hoisted(() => ({
  fetch: vi.fn<(url: string) => Promise<Response>>()
}))

vi.mock('electron', () => ({ net: releaseNetwork }))
vi.mock('./updater-release-api-token', () => ({
  resolveReleaseApiToken: async () => null,
  rejectReleaseApiToken: () => {
    throw new Error('Synthetic release list cannot use credentials')
  }
}))

import { listMainRepoReleaseBuildsUntil, listReleaseBuilds } from './updater-release-builds'

const X64 = 'latest-linux.yml'
const ARM64 = 'latest-linux-arm64.yml'

function entry(tag: string, ...assetNames: string[]) {
  return { tag_name: tag, assets: assetNames.map((name) => ({ name })) }
}

afterEach(() => {
  releaseNetwork.fetch.mockReset()
})

it.each([
  { arch: 'x64' as const, ownTag: 'v3.1.3' },
  { arch: 'arm64' as const, ownTag: 'v3.1.2' }
])('filters out the other architecture in the Linux $arch picker', async ({ arch, ownTag }) => {
  releaseNetwork.fetch.mockResolvedValueOnce(
    Response.json([
      entry('v3.1.3', X64, 'tavro-linux.AppImage'),
      entry('v3.1.2', ARM64, 'tavro-linux-arm64.AppImage'),
      entry('v3.1.1', X64, ARM64, 'tavro-linux.AppImage', 'tavro-linux-arm64.AppImage'),
      entry('v3.1.0', 'latest-mac.yml', 'latest.yml')
    ])
  )
  expect((await listReleaseBuilds('stable', 'linux', arch)).map(({ tag }) => tag)).toEqual([
    ownTag,
    'v3.1.1'
  ])
  expect(releaseNetwork.fetch).toHaveBeenCalledTimes(1)
})

it('continues delay lookup beyond a full page of releases for the other Linux architecture', async () => {
  releaseNetwork.fetch
    .mockResolvedValueOnce(
      Response.json(Array.from({ length: 20 }, (_, i) => entry(`v3.1.${20 - i}`, ARM64)))
    )
    .mockResolvedValueOnce(Response.json([entry('v3.1.0', X64)]))

  const builds = await listMainRepoReleaseBuildsUntil((page) => page.length > 0, 'linux', 'x64')
  expect(builds.map(({ tag }) => tag)).toEqual(['v3.1.0'])
  expect(releaseNetwork.fetch).toHaveBeenCalledTimes(2)
  expect(releaseNetwork.fetch).toHaveBeenNthCalledWith(
    2,
    expect.stringContaining('per_page=20&page=2'),
    expect.anything()
  )
})

it.each([
  { platform: 'darwin' as const, manifest: 'latest-mac.yml' },
  { platform: 'win32' as const, manifest: 'latest.yml' }
])('still reads the $platform platform manifest', async ({ platform, manifest }) => {
  releaseNetwork.fetch.mockResolvedValueOnce(
    Response.json([entry('v3.0.2', X64, ARM64), entry('v3.0.1', manifest)])
  )
  expect((await listReleaseBuilds('stable', platform, 'arm64')).map(({ tag }) => tag)).toEqual([
    'v3.0.1'
  ])
})
