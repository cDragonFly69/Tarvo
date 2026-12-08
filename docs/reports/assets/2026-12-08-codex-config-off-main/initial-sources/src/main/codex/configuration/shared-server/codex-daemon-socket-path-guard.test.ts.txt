import { describe, expect, it } from 'vitest'
import {
  applyCodexDaemonOverride,
  CODEX_DAEMON_OVERRIDE_MARKER,
  isOnlyCodexDaemonOverride,
  stripCodexDaemonOverride
} from './codex-daemon-socket-path-guard'

describe('Codex daemon override ownership marker', () => {
  it('writes the Tavro marker and removes the previous persisted marker', () => {
    const legacy =
      '[features]\ndaemon_auto_start = false # orca: CODEX_HOME too long for the daemon socket\n'
    const migrated = applyCodexDaemonOverride(legacy, '/managed/home', true)

    expect(migrated).toContain(CODEX_DAEMON_OVERRIDE_MARKER)
    expect(migrated).not.toContain('# orca:')
    expect(isOnlyCodexDaemonOverride(legacy)).toBe(true)
    expect(stripCodexDaemonOverride(legacy)).toBe('')
  })
})
