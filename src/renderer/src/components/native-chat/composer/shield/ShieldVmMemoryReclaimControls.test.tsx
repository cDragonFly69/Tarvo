// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShieldVmMemoryReclaimReason } from '../../../../../../shared/security/shield-types'
import { ShieldVmMemoryReclaimControls } from './ShieldVmMemoryReclaimControls'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback?: string) => {
    const english: Record<string, string> = {
      'components.native-chat.composer.shield.reclaimActiveSessions':
        'Isolation sessions are still running, so the virtual environment stays on.',
      'components.native-chat.composer.shield.reclaimProbeUnavailable':
        'Could not confirm whether other containers are running, so the virtual environment stays on.',
      'components.native-chat.composer.shield.reclaimUnsupported':
        'This virtual environment cannot be paused safely, so it stays on to avoid affecting other software on this computer.'
    }
    return english[key] ?? fallback ?? key
  }
}))

afterEach(() => {
  cleanup()
})

describe('ShieldVmMemoryReclaimControls idle reasons', () => {
  it.each<[ShieldVmMemoryReclaimReason, string, string]>([
    [
      'active-sessions',
      '还有隔离会话在运行，已保留虚拟环境',
      'Isolation sessions are still running, so the virtual environment stays on.'
    ],
    [
      'probe-unavailable',
      '暂时无法确认是否还有其他容器，已保留虚拟环境',
      'Could not confirm whether other containers are running, so the virtual environment stays on.'
    ],
    [
      'unsupported-backend',
      '当前虚拟环境不支持安全暂停，已保留运行，避免影响这台电脑上的其他软件。',
      'This virtual environment cannot be paused safely, so it stays on to avoid affecting other software on this computer.'
    ]
  ])('renders %s from the catalog and ignores the raw message', (reason, raw, english) => {
    render(
      <ShieldVmMemoryReclaimControls
        idPrefix="shield"
        autoStop
        reclaim={{ state: 'idle', reason, message: raw }}
        onToggle={() => undefined}
        onReclaimNow={() => undefined}
      />
    )
    expect(screen.getByTestId('shield-memory-reclaim-status').textContent).toBe(english)
    expect(screen.getByTestId('shield-memory-reclaim-status').textContent).not.toContain(raw)
  })

  it('does not paint an unkeyed idle message', () => {
    render(
      <ShieldVmMemoryReclaimControls
        idPrefix="shield"
        autoStop
        reclaim={{ state: 'idle', message: '还有隔离会话在运行，已保留虚拟环境' }}
        onToggle={() => undefined}
        onReclaimNow={() => undefined}
      />
    )
    expect(screen.queryByTestId('shield-memory-reclaim-status')).toBeNull()
  })
})
