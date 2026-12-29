import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { botsRootFolder } from '../../../bots/bot-home'
import { isBotCoordinatorWorkspace } from '../shield-bot-host'
import { prepareShieldLaunch } from '../shield-session-launch'
import {
  configureShieldSettingsStore,
  resetShieldSettingsStoreForTests
} from '../shield-settings-store'

vi.mock('../../../network/managed/network-desktop', () => ({
  getManagedNetworkIfConfigured: () => undefined
}))

const tempDirs: string[] = []
let home = ''

function installHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'shield-bot-home-'))
  tempDirs.push(home)
  const appData = join(home, 'Library', 'Application Support')
  setAppEnvironment({
    getPath: (name) => {
      if (name === 'home') {
        return home
      }
      if (name === 'appData') {
        return appData
      }
      if (name === 'userData') {
        return join(appData, 'Tavro')
      }
      return home
    },
    getAppPath: () => home,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  return home
}

afterEach(() => {
  resetShieldSettingsStoreForTests()
})

afterAll(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('bot coordinator host exemption', () => {
  beforeAll(() => {
    home = installHome()
  })

  it('treats a bot home as a coordinator and leaves project paths in the container path', () => {
    const root = botsRootFolder()
    expect(isBotCoordinatorWorkspace([join(root, 'rust-migration')], root)).toBe(true)
    expect(isBotCoordinatorWorkspace([root], root)).toBe(false)
    expect(isBotCoordinatorWorkspace(['/tmp/project'], root)).toBe(false)
    expect(isBotCoordinatorWorkspace([`${root}-extra/name`], root)).toBe(false)
  })

  it('rejects dotdot traversal, a symlink out of the bots root, and a mixed path list', () => {
    const root = mkdtempSync(join(tmpdir(), 'shield-bots-root-'))
    const outside = mkdtempSync(join(tmpdir(), 'shield-bots-outside-'))
    tempDirs.push(root, outside)
    const steward = join(root, 'rust-migration')
    mkdirSync(steward)
    const link = join(root, 'linked-repo')
    symlinkSync(outside, link)
    const escaped = join(root, 'rust-migration', '..', '..', 'code', 'repo')

    expect(isBotCoordinatorWorkspace([escaped], root)).toBe(false)
    expect(isBotCoordinatorWorkspace([link], root)).toBe(false)
    expect(isBotCoordinatorWorkspace([steward, outside], root)).toBe(false)
    expect(isBotCoordinatorWorkspace([steward, join(root, 'other-bot')], root)).toBe(true)
  })

  it('keeps a bot home on the host while a project workspace never launches without a protected route', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shield-bot-store-'))
    tempDirs.push(dir)
    const store = configureShieldSettingsStore(dir)
    await store.updateSettings({ enabled: true, isolationTier: 'vm-isolation' })
    const botHome = join(botsRootFolder(), 'rust-migration')

    const botLaunch = await prepareShieldLaunch({
      agent: 'claude',
      accountKey: 'acct-1',
      workspacePaths: [botHome]
    })
    expect(botLaunch.enabled).toBe(false)
    expect(botLaunch.container).toBe(false)
    expect(botLaunch.mapPath(botHome)).toBe(botHome)
    await botLaunch.dispose()

    await expect(
      prepareShieldLaunch({
        agent: 'codex',
        accountKey: 'acct-1',
        workspacePaths: [join(home, 'code', 'tavro')]
      })
    ).rejects.toMatchObject({ code: 'SHIELD_PROXY_NOT_CONFIGURED' })
  })
})
