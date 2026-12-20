import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReport,
  MuyuLocalEnvironment
} from '../../../shared/muyu/environment-check/environment-check-types'
import { applyEnvironmentFixes } from './environment-check-fix'
import {
  backupStorePath,
  listBackupSummaries,
  restoreEnvironmentBackups,
  validateBackupTarget
} from './environment-check-backup'
import type { MuyuProcessResult } from './run-process'

type ProcessCall = { program: string; args: string[] }
type Runner = (input: {
  program: string
  args: string[]
  timeoutMs?: number
}) => Promise<MuyuProcessResult>

const ok = (stdout = ''): MuyuProcessResult => ({ code: 0, stdout, stderr: '' })
const fail = (stderr = ''): MuyuProcessResult => ({ code: 1, stdout: '', stderr })

function makeReport(
  options: {
    platform?: string
    local?: Partial<MuyuLocalEnvironment>
    items?: Partial<Record<MuyuEnvironmentCheckItem['id'], Partial<MuyuEnvironmentCheckItem>>>
  } = {}
): MuyuEnvironmentCheckReport {
  const platform = options.platform ?? 'darwin'
  const local: MuyuLocalEnvironment = {
    platform,
    locationServicesState: 'enabled',
    timezone: 'Asia/Shanghai',
    rawTimezoneName: 'Asia/Shanghai',
    utcOffsetMinutes: -480,
    regionCode: 'CN',
    geolocationCountryCode: null,
    geolocationCoordinates: null,
    systemLanguage: 'zh-Hans-CN',
    systemLocale: 'zh_CN',
    ...options.local
  }
  const ids: MuyuEnvironmentCheckItem['id'][] = [
    'proxy-ip',
    'ip-stability',
    'dns-leak',
    'location-services',
    'timezone',
    'location-match',
    'system-language',
    'ai-connectivity'
  ]
  const defaults: Record<string, Partial<MuyuEnvironmentCheckItem>> = {
    timezone: {
      status: 'warn',
      reason: 'mismatch',
      fixKind: 'auto',
      settingsPane: 'timezone'
    },
    'location-match': {
      status: 'warn',
      reason: 'mismatch',
      fixKind: 'auto',
      settingsPane: 'region'
    },
    'system-language': {
      status: 'warn',
      reason: 'mismatch',
      fixKind: 'auto',
      settingsPane: 'language'
    }
  }
  const items: MuyuEnvironmentCheckItem[] = ids.map((id) => ({
    id,
    status: 'pass',
    mainlandChina: false,
    reason: 'ok',
    fixKind: null,
    settingsPane: null,
    ...defaults[id],
    ...options.items?.[id]
  }))
  return {
    checkedAt: 1,
    route: { kind: 'proxy-setting', proxyUrl: 'http://127.0.0.1:7890', takeover: true },
    proxyIp: {
      ip: '203.0.113.10',
      countryCode: 'US',
      countryName: 'United States',
      region: 'California',
      city: 'Los Angeles',
      timezone: 'America/Los_Angeles',
      utcOffsetMinutes: -480,
      languages: ['en-US'],
      isp: 'Example',
      hostingKind: 'isp',
      coordinates: null
    },
    local,
    aiConnectivity: null,
    items,
    hasMainlandChinaWarning: false,
    hasAnyWarning: true,
    allPassed: false,
    hasAutoFixableItems: true
  }
}

function recordingRunner(
  handler: (call: ProcessCall) => MuyuProcessResult | Promise<MuyuProcessResult>
): { calls: ProcessCall[]; run: Runner } {
  const calls: ProcessCall[] = []
  return {
    calls,
    run: async (input) => {
      const call = { program: input.program, args: input.args }
      calls.push(call)
      return handler(call)
    }
  }
}

async function readEntries(backupRoot: string): Promise<
  {
    itemId: string
    backedUpAt: number
    targets: { kind: string; path: string; existed: boolean; value: unknown }[]
  }[]
> {
  const raw = await readFile(backupStorePath(backupRoot), 'utf8')
  return (JSON.parse(raw) as { entries: never[] }).entries
}

const onlyRegionFail = {
  timezone: { status: 'pass' as const, fixKind: null },
  'system-language': { status: 'pass' as const, fixKind: null }
}
const onlyLanguageFail = {
  timezone: { status: 'pass' as const, fixKind: null },
  'location-match': { status: 'pass' as const, fixKind: null }
}

describe('environment check backup hardening', () => {
  let backupRoot = ''

  beforeEach(async () => {
    backupRoot = await mkdtemp(join(tmpdir(), 'tavro-env-hardening-'))
  })

  afterEach(async () => {
    await rm(backupRoot, { recursive: true, force: true })
  })

  it('deduplicates shared targets across items and restores the original once', async () => {
    const report = makeReport({
      platform: 'linux',
      items: { timezone: { status: 'pass', fixKind: null } }
    })
    const fix = recordingRunner((call) => {
      if (call.program === 'localectl' && call.args[0] === 'status') {
        return ok('System Locale: LANG=zh_CN.UTF-8\n')
      }
      return ok()
    })
    await applyEnvironmentFixes(report, {
      platform: 'linux',
      run: fix.run,
      backupRoot,
      now: () => 100,
      env: {}
    })
    expect(
      fix.calls.filter((call) => call.program === 'localectl' && call.args[0] === 'status')
    ).toHaveLength(1)
    expect(
      fix.calls.filter((call) => call.program === 'localectl' && call.args[0] === 'set-locale')
    ).toEqual([{ program: 'localectl', args: ['set-locale', 'LANG=en_US.UTF-8'] }])
    const entries = await readEntries(backupRoot)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      itemId: 'location-match',
      targets: [
        {
          kind: 'linux-locale',
          path: 'system.locale',
          existed: true,
          value: 'zh_CN.UTF-8'
        }
      ]
    })

    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups(undefined, {
      platform: 'linux',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(result.restoredItems).toEqual(['location-match'])
    expect(result.backups).toEqual([])
    expect(restore.calls).toEqual([
      { program: 'localectl', args: ['set-locale', 'LANG=zh_CN.UTF-8'] }
    ])
  })

  it('never captures an already-fixed shared target as the original on a later fix', async () => {
    let currentLocale = 'zh_CN.UTF-8'
    const fix = recordingRunner((call) => {
      if (call.program === 'localectl' && call.args[0] === 'status') {
        return ok(`System Locale: LANG=${currentLocale}\n`)
      }
      if (call.program === 'localectl' && call.args[0] === 'set-locale') {
        currentLocale = call.args[1].slice('LANG='.length)
        return ok()
      }
      return ok()
    })
    await applyEnvironmentFixes(makeReport({ platform: 'linux', items: onlyRegionFail }), {
      platform: 'linux',
      run: fix.run,
      backupRoot,
      now: () => 10,
      env: {}
    })
    expect(currentLocale).toBe('en_US.UTF-8')
    expect(
      fix.calls.filter((call) => call.program === 'localectl' && call.args[0] === 'status')
    ).toHaveLength(1)

    await applyEnvironmentFixes(makeReport({ platform: 'linux', items: onlyLanguageFail }), {
      platform: 'linux',
      run: fix.run,
      backupRoot,
      now: () => 20,
      env: {}
    })
    expect(
      fix.calls.filter((call) => call.program === 'localectl' && call.args[0] === 'status')
    ).toHaveLength(1)
    const entries = await readEntries(backupRoot)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      itemId: 'location-match',
      targets: [{ path: 'system.locale', value: 'zh_CN.UTF-8' }]
    })

    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups(undefined, {
      platform: 'linux',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(restore.calls).toEqual([
      { program: 'localectl', args: ['set-locale', 'LANG=zh_CN.UTF-8'] }
    ])
  })

  it('keeps the earliest original when legacy duplicate snapshots share a target', async () => {
    const snapshot = {
      version: 1,
      entries: [
        {
          itemId: 'location-match',
          backedUpAt: 10,
          summary: 'early',
          targets: [
            {
              kind: 'linux-locale',
              path: 'system.locale',
              existed: true,
              value: 'zh_CN.UTF-8',
              summary: 'System language: zh_CN.UTF-8'
            }
          ]
        },
        {
          itemId: 'system-language',
          backedUpAt: 20,
          summary: 'late',
          targets: [
            {
              kind: 'linux-locale',
              path: 'system.locale',
              existed: true,
              value: 'en_US.UTF-8',
              summary: 'System language: en_US.UTF-8'
            }
          ]
        }
      ]
    }
    await writeFile(backupStorePath(backupRoot), JSON.stringify(snapshot), { mode: 0o600 })
    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups(undefined, {
      platform: 'linux',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(result.restoredItems).toEqual(['location-match', 'system-language'])
    expect(restore.calls).toEqual([
      { program: 'localectl', args: ['set-locale', 'LANG=zh_CN.UTF-8'] }
    ])
  })

  it('parses quoted and unquoted AppleLanguages entries without dropping values', async () => {
    const report = makeReport({ items: onlyLanguageFail })
    const fix = recordingRunner((call) => {
      if (call.program === '/usr/bin/defaults' && call.args[0] === 'read') {
        if (call.args[2] === 'AppleLocale') {
          return ok('zh_CN\n')
        }
        if (call.args[2] === 'Country') {
          return ok('CN\n')
        }
        if (call.args[2] === 'AppleLanguages') {
          return ok('(\n    "zh-Hans-CN",\n    en,\n    "ja-JP",\n    fr\n)\n')
        }
      }
      return ok()
    })
    await applyEnvironmentFixes(report, {
      platform: 'darwin',
      run: fix.run,
      backupRoot,
      now: () => 30,
      env: {}
    })
    const entries = await readEntries(backupRoot)
    const languages = entries[0].targets.find(
      (target) => target.path === 'NSGlobalDomain.AppleLanguages'
    )
    expect(languages?.value).toEqual(['zh-Hans-CN', 'en', 'ja-JP', 'fr'])

    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups(undefined, {
      platform: 'darwin',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(result.requiresLogoutOrRestart).toBe(true)
    expect(
      restore.calls.filter((call) => call.args[0] === 'write' && call.args[2] === 'AppleLanguages')
    ).toEqual([
      {
        program: '/usr/bin/defaults',
        args: [
          'write',
          'NSGlobalDomain',
          'AppleLanguages',
          '-array',
          'zh-Hans-CN',
          'en',
          'ja-JP',
          'fr'
        ]
      }
    ])
  })

  it('fails closed when registry capture fails for non-missing errors', async () => {
    const report = makeReport({ platform: 'win32', items: onlyRegionFail })
    for (const stderr of ['ERROR: Access is denied.', 'timed out']) {
      const runner = recordingRunner((call) => {
        if (call.program === 'reg.exe' && call.args[0] === 'query') {
          return fail(stderr)
        }
        return ok()
      })
      await expect(
        applyEnvironmentFixes(report, {
          platform: 'win32',
          run: runner.run,
          backupRoot,
          env: {}
        })
      ).rejects.toThrow(/Could not read Region name from the registry/)
      expect(runner.calls.some((call) => call.args[0] === 'add')).toBe(false)
      expect(await listBackupSummaries({ backupRoot })).toEqual([])
    }

    const missing = recordingRunner((call) => {
      if (call.program === 'reg.exe' && call.args[0] === 'query') {
        return fail('ERROR: The system was unable to find the specified registry key or value.')
      }
      return ok()
    })
    await applyEnvironmentFixes(report, {
      platform: 'win32',
      run: missing.run,
      backupRoot,
      now: () => 40,
      env: {}
    })
    const entries = await readEntries(backupRoot)
    expect(entries[0].targets.map((target) => target.existed)).toEqual([false, false])
    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups('location-match', {
      platform: 'win32',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(restore.calls.map((call) => [call.args[0], call.args[3]])).toEqual([
      ['delete', 'Name'],
      ['delete', 'Nation']
    ])
  })

  it('fails closed for gsettings capture errors and marks absent only on missing schema', async () => {
    const report = makeReport({
      platform: 'linux',
      items: {
        timezone: { status: 'pass', fixKind: null },
        'location-match': { status: 'pass', fixKind: null },
        'system-language': { status: 'pass', fixKind: null },
        'location-services': {
          status: 'warn',
          reason: 'mismatch',
          fixKind: 'auto',
          settingsPane: 'location-services'
        }
      }
    })
    const denied = recordingRunner((call) => {
      if (call.program === 'gsettings' && call.args[0] === 'get') {
        return fail('Failed to connect to bus: No medium found')
      }
      return ok()
    })
    await expect(
      applyEnvironmentFixes(report, {
        platform: 'linux',
        run: denied.run,
        backupRoot,
        env: {}
      })
    ).rejects.toThrow(/Could not read Location services/)
    expect(denied.calls.some((call) => call.args[0] === 'set')).toBe(false)
    expect(await listBackupSummaries({ backupRoot })).toEqual([])

    const missing = recordingRunner((call) => {
      if (call.program === 'gsettings' && call.args[0] === 'get') {
        return fail('No such schema “org.gnome.system.location”')
      }
      return ok()
    })
    await applyEnvironmentFixes(report, {
      platform: 'linux',
      run: missing.run,
      backupRoot,
      now: () => 50,
      env: {}
    })
    const entries = await readEntries(backupRoot)
    expect(entries[0].targets[0]).toMatchObject({ existed: false, value: null })
    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups('location-services', {
      platform: 'linux',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(restore.calls).toEqual([
      { program: 'gsettings', args: ['reset', 'org.gnome.system.location', 'enabled'] }
    ])
  })

  it('fails closed for locale capture errors and marks absent only for explicit missing output', async () => {
    const report = makeReport({ platform: 'linux', items: onlyLanguageFail })
    for (const stderr of ['Failed to connect to bus: No medium found', 'spawn localectl ENOENT']) {
      const runner = recordingRunner((call) => {
        if (call.program === 'localectl' && call.args[0] === 'status') {
          return fail(stderr)
        }
        return ok()
      })
      await expect(
        applyEnvironmentFixes(report, {
          platform: 'linux',
          run: runner.run,
          backupRoot,
          env: {}
        })
      ).rejects.toThrow(/Could not read System language/)
      expect(runner.calls.some((call) => call.args[0] === 'set-locale')).toBe(false)
      expect(await listBackupSummaries({ backupRoot })).toEqual([])
    }

    const missing = recordingRunner((call) => {
      if (call.program === 'localectl' && call.args[0] === 'status') {
        return fail('No locale configured')
      }
      return ok()
    })
    await applyEnvironmentFixes(report, {
      platform: 'linux',
      run: missing.run,
      backupRoot,
      now: () => 60,
      env: {}
    })
    const entries = await readEntries(backupRoot)
    expect(entries[0].targets[0]).toMatchObject({ existed: false, value: null })
  })

  it('rejects time zone backups marked as absent', () => {
    for (const [kind, path] of [
      ['macos-timezone', '/etc/localtime'],
      ['windows-timezone', 'system.timezone'],
      ['linux-timezone', '/etc/localtime']
    ] as const) {
      expect(() =>
        validateBackupTarget({
          kind,
          path,
          existed: false,
          value: null,
          summary: 'x'
        } as never)
      ).toThrow(/must have existed/)
    }
    expect(() =>
      validateBackupTarget({
        kind: 'macos-default',
        path: 'NSGlobalDomain.AppleLocale',
        existed: false,
        value: null,
        summary: 'x'
      } as never)
    ).not.toThrow()
  })

  it('removes newly written backups when administrator approval is cancelled', async () => {
    const report = makeReport({
      items: {
        'location-match': { status: 'pass', fixKind: null },
        'system-language': { status: 'pass', fixKind: null }
      }
    })
    const runner = recordingRunner((call) => {
      if (call.program === 'readlink') {
        return ok('/var/db/timezone/zoneinfo/Asia/Shanghai\n')
      }
      if (call.program === '/usr/bin/osascript') {
        return fail('User canceled. (-128)')
      }
      return ok()
    })
    const outcome = await applyEnvironmentFixes(report, {
      platform: 'darwin',
      run: runner.run,
      backupRoot,
      now: () => 70,
      env: {}
    })
    expect(outcome.cancelledByUser).toBe(true)
    expect(outcome.appliedItems).toEqual([])
    expect(await listBackupSummaries({ backupRoot })).toEqual([])
    expect((await readEntries(backupRoot)).length).toBe(0)
  })

  it('removes residual backups for fixes that did not take effect without touching existing backups', async () => {
    const regionReport = makeReport({ items: onlyRegionFail })
    const regionFix = recordingRunner((call) => {
      if (call.program === '/usr/bin/defaults' && call.args[0] === 'read') {
        return ok(call.args[2] === 'AppleLocale' ? 'zh_CN\n' : 'CN\n')
      }
      return ok()
    })
    await applyEnvironmentFixes(regionReport, {
      platform: 'darwin',
      run: regionFix.run,
      backupRoot,
      now: () => 80,
      env: {}
    })
    expect((await readEntries(backupRoot)).map((entry) => entry.itemId)).toEqual(['location-match'])

    const failingTimezone = recordingRunner((call) => {
      if (call.program === 'readlink') {
        return ok('/var/db/timezone/zoneinfo/Asia/Shanghai\n')
      }
      if (call.program === '/usr/bin/osascript') {
        return fail('systemsetup: operation failed')
      }
      if (call.program === '/usr/bin/defaults' && call.args[0] === 'read') {
        return ok(call.args[2] === 'AppleLocale' ? 'zh_CN\n' : 'CN\n')
      }
      return ok()
    })
    const outcome = await applyEnvironmentFixes(
      makeReport({ items: { 'system-language': { status: 'pass', fixKind: null } } }),
      { platform: 'darwin', run: failingTimezone.run, backupRoot, now: () => 90, env: {} }
    )
    expect(outcome.cancelledByUser).toBe(false)
    expect(outcome.appliedItems).toEqual(['location-match'])
    expect((await readEntries(backupRoot)).map((entry) => entry.itemId)).toEqual(['location-match'])
  })
})
