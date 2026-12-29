import { runProcessSync } from '@tavro/process-host'
import { describe, expect, it, vi } from 'vitest'
import { resolveRemoteRustExecutable } from '../ssh/config/rust-remote-ssh-bridge'
import { callRustInprocess } from './rust-inprocess-module'

const windowBounds = {
  op: 'validate_persisted',
  bounds: { x: 0, y: 0, width: 900, height: 700 },
  minWidth: 600,
  minHeight: 400,
  strictAboveMin: true
}

describe('in-process Rust module', () => {
  it.each([
    ['desktop-window-bounds', windowBounds],
    ['desktop-updater-policy', { op: 'compare_versions', left: '1.4.265-rc.1', right: '1.4.264' }],
    [
      'desktop-menu-tray',
      {
        op: 'evaluate_menu_state',
        input: {
          platform: 'win32',
          appUpdatesEnabled: true,
          publisherServicesEnabled: true,
          hasQuitHandler: true,
          hasQuitAndStopAllSessions: false
        }
      }
    ],
    ['desktop-notification-policy', { op: 'parse_macos_focus', rawJson: '{"data":[]}' }],
    ['desktop-windows-metadata', { op: 'inspect_dpapi_blob', blobBase64: 'AQAAANCMnd8=' }],
    [
      'desktop-browser-policy',
      { op: 'normalize_navigation_url', url: 'https://例え.jp/a b?q=1#x' }
    ],
    ['desktop-password-vault', { op: 'to_origin', url: 'https://user@Example.com:443/x' }],
    [
      'desktop-code-workbench',
      { op: 'parse_command', value: { kind: 'openFile', path: '..\\secret' } }
    ],
    ['remote-routing', { op: 'parse_host_id', value: 'ssh:prod' }],
    [
      'remote-ssh-config',
      {
        op: 'parse_config',
        content: 'Host a b\n  HostName 10.0.0.1\n  Port 2222\n',
        homeDir: '/home/dev',
        programData: null,
        platform: 'linux'
      }
    ],
    [
      'remote-ssh-protocol',
      {
        op: 'parse_known_hosts',
        contents: 'example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA==\n'
      }
    ],
    ['remote-ssh-scheduler', { op: 'classify_error', input: { message: 'ETIMEDOUT' } }],
    ['remote-ssh-bridge', { op: 'browse_build_posix_command', dirPath: "/tmp/it's" }],
    ['remote-mobile-bridge', { op: 'pairing_classify_hostname', hostname: 'fd7a:115c:a1e0::1' }]
  ])('%s answers exactly like the standalone binary', (command, payload) => {
    const input = `${JSON.stringify(payload)}\n`
    const standalone = runProcessSync({
      program: resolveRemoteRustExecutable(),
      args: [command],
      input
    })
    expect(standalone.code).toBe(0)
    expect(standalone.stdout).not.toContain('invalid_request')
    expect(callRustInprocess(command, input)).toBe(standalone.stdout)
  })

  it('refuses to answer before it is loaded and recovers after a rejected request', async () => {
    const input = `${JSON.stringify(windowBounds)}\n`
    expect(() => callRustInprocess('desktop-window-bounds', 'not json\n')).not.toThrow()
    expect(() => callRustInprocess('desktop-unknown', input)).toThrow('unsupported')
    expect(JSON.parse(callRustInprocess('desktop-window-bounds', input)).ok).toBe(true)

    vi.resetModules()
    const loaded = globalThis.__tavroRustInprocess
    globalThis.__tavroRustInprocess = undefined
    const unloaded = await import('./rust-inprocess-module')
    expect(() => unloaded.callRustInprocess('desktop-window-bounds', input)).toThrow('not loaded')
    globalThis.__tavroRustInprocess = loaded
  })
})
