import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { access as fsAccess } from 'node:fs/promises'

/** Electron 主进程的 asar 补丁会让 `Resources/app.asar` 自身的 access 报 ENOENT。 */
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<{ access: typeof fsAccess }>()
  return {
    ...actual,
    access: (
      target: Parameters<typeof actual.access>[0],
      mode?: Parameters<typeof actual.access>[1]
    ) => {
      if (typeof target === 'string' && target.endsWith('.asar')) {
        const error = new Error(`ENOENT, not found in ${target}`) as NodeJS.ErrnoException
        error.code = 'ENOENT'
        return Promise.reject(error)
      }
      return actual.access(target, mode)
    }
  }
})

import {
  assertHarnessBundle,
  desktopAiBases,
  hostLooksLikeDsh,
  isSealedDesktopHost
} from './dsh-purge-gate'

describe('asar 封包宿主在 Electron 的 fs 下仍被认出', () => {
  let root = ''
  let bundle = ''
  const previous = process.env.DSH_DESKTOP_INSTALL

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'dsh-asar-'))
    bundle = path.join(root, 'DeepSeek Harness.app')
    const resources = path.join(bundle, 'Contents', 'Resources')
    mkdirSync(resources, { recursive: true })
    writeFileSync(path.join(resources, 'app.asar'), 'sealed')
    process.env.DSH_DESKTOP_INSTALL = bundle
  })

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.DSH_DESKTOP_INSTALL
    } else {
      process.env.DSH_DESKTOP_INSTALL = previous
    }
    rmSync(root, { recursive: true, force: true })
  })

  it('app.asar 自身读不到时，仍判定为封包宿主并放行破甲', async () => {
    const { sealed } = desktopAiBases(bundle)
    expect(await hostLooksLikeDsh(sealed)).toBe(true)
    expect(await isSealedDesktopHost(sealed)).toBe(true)
    expect(await assertHarnessBundle(sealed)).toBe(bundle)
  })
})
