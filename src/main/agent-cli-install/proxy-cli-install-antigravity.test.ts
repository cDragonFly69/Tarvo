import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getTarProgram } from '../../shared/archives/zip-extractor-command'
import { installAntigravityCli } from './proxy-cli-install-antigravity'

const tempDirs: string[] = []
afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true })
  }
})

describe('installAntigravityCli', () => {
  it.skipIf(process.platform === 'win32')(
    'downloads the signed manifest build through the injected fetcher and installs agy',
    async () => {
      const workDir = await mkdtemp(join(tmpdir(), 'tavro-agy-install-test-'))
      tempDirs.push(workDir)
      const sourceDir = join(workDir, 'source')
      mkdirSync(sourceDir, { recursive: true })
      const binaryPath = join(sourceDir, 'antigravity')
      writeFileSync(binaryPath, '#!/bin/sh\necho "agy 1.2.3"\n')
      chmodSync(binaryPath, 0o755)
      const archivePath = join(workDir, 'agy.tar.gz')
      execFileSync(getTarProgram(), ['-czf', archivePath, '-C', sourceDir, 'antigravity'])
      const archive = await readFile(archivePath)
      const sha512 = createHash('sha512').update(archive).digest('hex')
      const downloadUrl =
        'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.2.3/darwin_arm64.tar.gz'
      const manifestUrl =
        'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/darwin_arm64.json'
      const requests: string[] = []
      const fetchImpl = async (url: string, init?: RequestInit) => {
        requests.push(`${init?.method ?? 'GET'} ${url}`)
        if (url === manifestUrl) {
          return new Response(JSON.stringify({ version: '1.2.3', url: downloadUrl, sha512 }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        }
        if (url === downloadUrl && init?.method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: { 'content-length': String(archive.byteLength) }
          })
        }
        if (url === downloadUrl) {
          return new Response(archive, { status: 200 })
        }
        return new Response('not found', { status: 404 })
      }
      const home = join(workDir, 'home')
      const phases: string[] = []
      const progress: number[] = []
      const result = await installAntigravityCli({
        fetch: fetchImpl,
        env: { HOME: home, PATH: '/usr/bin:/bin' },
        platform: 'darwin',
        arch: 'arm64',
        signal: new AbortController().signal,
        onPhase: (phase) => phases.push(phase),
        onBytes: (bytes, total) => progress.push(total ?? bytes)
      })
      expect(result).toEqual({ version: '1.2.3' })
      expect(phases).toEqual(['downloading', 'installing'])
      expect(progress.at(-1)).toBe(archive.byteLength)
      const installed = join(home, '.local', 'bin', 'agy')
      expect(await readFile(installed, 'utf8')).toBe('#!/bin/sh\necho "agy 1.2.3"\n')
      expect((await stat(installed)).mode & 0o111).not.toBe(0)
      expect(requests).toEqual([`GET ${manifestUrl}`, `HEAD ${downloadUrl}`, `GET ${downloadUrl}`])
    }
  )
})
