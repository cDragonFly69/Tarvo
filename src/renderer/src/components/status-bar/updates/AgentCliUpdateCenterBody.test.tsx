// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'
import { AgentCliUpdateCenterBody } from './AgentCliUpdateCenterBody'

function renderBody(overrides: { checking?: boolean; updateStatus?: UpdateStatus } = {}) {
  return render(
    <AgentCliUpdateCenterBody
      appVersion="1.4.217"
      updateStatus={overrides.updateStatus ?? { state: 'idle' }}
      groups={[]}
      installed={[]}
      checking={overrides.checking ?? false}
      lastCheckedAt={null}
      onCheckNow={() => {}}
      onUpdateRow={() => {}}
      onUpdateAll={() => {}}
      onDownloadAppUpdate={() => {}}
      onInstallAppUpdate={() => {}}
      onOpenSettings={() => {}}
    />
  )
}

afterEach(() => {
  cleanup()
})

describe('AgentCliUpdateCenterBody header badge', () => {
  it('shows the up-to-date badge only when idle and not checking', () => {
    const { container, rerender } = renderBody()
    expect(container.querySelector('[data-update-header-badge="up-to-date"]')).not.toBeNull()

    rerender(
      <AgentCliUpdateCenterBody
        appVersion="1.4.217"
        updateStatus={{ state: 'idle' }}
        groups={[]}
        installed={[]}
        checking
        lastCheckedAt={null}
        onCheckNow={() => {}}
        onUpdateRow={() => {}}
        onUpdateAll={() => {}}
        onDownloadAppUpdate={() => {}}
        onInstallAppUpdate={() => {}}
        onOpenSettings={() => {}}
      />
    )
    expect(container.querySelector('[data-update-header-badge="up-to-date"]')).toBeNull()
  })

  it('hides the up-to-date badge while the app update status is checking or error', () => {
    const { container, rerender } = renderBody({
      updateStatus: { state: 'checking', userInitiated: true }
    })
    expect(container.querySelector('[data-update-header-badge="up-to-date"]')).toBeNull()

    rerender(
      <AgentCliUpdateCenterBody
        appVersion="1.4.217"
        updateStatus={{ state: 'error', message: 'network down' }}
        groups={[]}
        installed={[]}
        checking={false}
        lastCheckedAt={null}
        onCheckNow={() => {}}
        onUpdateRow={() => {}}
        onUpdateAll={() => {}}
        onDownloadAppUpdate={() => {}}
        onInstallAppUpdate={() => {}}
        onOpenSettings={() => {}}
      />
    )
    expect(container.querySelector('[data-update-header-badge="up-to-date"]')).toBeNull()
    expect(container.querySelector('[data-update-app-status="error"]')).not.toBeNull()
  })
})
