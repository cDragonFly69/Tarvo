import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SERVE_LAUNCHD_LABEL_PREFIX } from './serve-bundle-coordination'
import { listInstalledServeServiceUnits } from './serve-service-unit-removal'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('serve service removal', () => {
  it("uninstalls Tavro services without touching Orca's", async () => {
    const home = await mkdtemp(join(tmpdir(), 'tavro-serve-services-'))
    roots.push(home)
    const launchAgents = join(home, 'Library', 'LaunchAgents')
    await mkdir(launchAgents, { recursive: true })
    await Promise.all(
      [SERVE_LAUNCHD_LABEL_PREFIX, 'com.stablyai.orca.serve'].map((prefix) =>
        writeFile(join(launchAgents, `${prefix}.plist`), '')
      )
    )

    const units = await listInstalledServeServiceUnits('darwin', home)

    expect(units.map((unit) => unit.name)).toEqual([SERVE_LAUNCHD_LABEL_PREFIX])
  })
})
