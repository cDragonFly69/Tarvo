import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  deepSeekHarnessInstallDirectories,
  detectDedicatedBundleAgentIds
} from './bundled-agent-cli-detection'

describe('bundled-agent-cli-detection', () => {
  it('returns platform-appropriate DeepSeek Harness install directories', () => {
    expect(deepSeekHarnessInstallDirectories('darwin', '/Users/alice', {})).toEqual([
      '/Users/alice/.local/bin',
      '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin',
      '/Users/alice/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin'
    ])
    expect(
      deepSeekHarnessInstallDirectories('win32', 'C:\\Users\\alice', {
        LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local'
      })
    ).toEqual([
      join('C:\\Users\\alice', '.local', 'bin'),
      join(
        'C:\\Users\\alice\\AppData\\Local',
        'Programs',
        'DeepSeek Harness',
        'resources',
        'runtime',
        'cli',
        'bin'
      ),
      join('C:\\Users\\alice\\AppData\\Local', 'DeepSeek Harness', 'bin')
    ])
    expect(deepSeekHarnessInstallDirectories('linux', '/home/alice', {})).toEqual([
      '/home/alice/.local/bin'
    ])
  })

  it('detects dsh in dedicated install directories without requiring dsh-tui on PATH', async () => {
    const fakeHome = await mkdtemp(join(tmpdir(), 'tavro-dsh-detect-'))
    try {
      const binDir = join(fakeHome, '.local', 'bin')
      await mkdir(binDir, { recursive: true })
      const dshPath = join(binDir, process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
      await writeFile(dshPath, '#!/bin/sh\necho 0.3.0\n', 'utf8')
      if (process.platform !== 'win32') {
        await chmod(dshPath, 0o755)
      }

      const detected = await detectDedicatedBundleAgentIds({
        enabledIds: new Set(['claude', 'codex', 'dsh']),
        alreadyDetected: new Set(['claude']),
        platform: process.platform,
        homePath: fakeHome
      })
      expect(detected).toEqual(['dsh'])

      const skippedDisabled = await detectDedicatedBundleAgentIds({
        enabledIds: new Set(['claude', 'codex']),
        alreadyDetected: new Set(),
        platform: process.platform,
        homePath: fakeHome
      })
      expect(skippedDisabled).toEqual([])
    } finally {
      await rm(fakeHome, { recursive: true, force: true })
    }
  })
})
