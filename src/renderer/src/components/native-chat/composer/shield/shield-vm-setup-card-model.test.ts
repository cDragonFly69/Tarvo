import { describe, expect, it } from 'vitest'
import type { ShieldVmRuntimeStatus } from '../../../../../../shared/security/shield-types'
import { failedShieldVmSetupProgress } from './shield-vm-setup-progress'
import {
  resolveShieldVmSetupAction,
  shieldVmLaunchStatusNotice
} from './shield-vm-setup-card-model'

const runtime: ShieldVmRuntimeStatus = {
  available: false,
  backend: 'orbstack',
  version: '2',
  vmName: 'orbstack',
  state: 'running',
  installHint: '',
  installedAppName: 'OrbStack'
}

describe('resolveShieldVmSetupAction', () => {
  it('keeps a successful launch message as a status, not a retry alert', () => {
    const notice = shieldVmLaunchStatusNotice('OrbStack 已打开')
    expect(notice).toBe('OrbStack 已打开')
    expect(shieldVmLaunchStatusNotice('   ')).toBeNull()
    expect(resolveShieldVmSetupAction({ runtime, progress: null, actionNotice: notice })).toEqual({
      action: 'configure',
      failureText: null,
      busy: false
    })
  })

  it('still treats a failed setup step as a retry alert', () => {
    const progress = failedShieldVmSetupProgress('connect ECONNREFUSED', 'failed-1', 'OrbStack')
    const decision = resolveShieldVmSetupAction({
      runtime,
      progress,
      actionNotice: 'OrbStack 已打开'
    })
    expect(decision.action).toBe('retry')
    expect(decision.failureText).toContain('网络连接异常')
    expect(decision.failureText).not.toContain('OrbStack 已打开')
  })
})
