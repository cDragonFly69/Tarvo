import { defineFixture } from '../../../component-fixtures/component-fixture'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { CuaDriverPermissionGuide, CuaDriverPermissionSetup } from './CuaDriverPermissionSetup'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

function guide(target: RuntimeClientTarget) {
  return (
    <Dialog open>
      <DialogContent surface="security" size="flush" scrollable showCloseButton={false}>
        <CuaDriverPermissionGuide target={target} onClose={() => {}} />
      </DialogContent>
    </Dialog>
  )
}

export const local = defineFixture({
  width: 720,
  render: () => guide({ kind: 'local' })
})

export const narrow = defineFixture({
  width: 360,
  render: () => guide({ kind: 'local' })
})

export const remote = defineFixture({
  width: 720,
  render: () => guide({ kind: 'environment', environmentId: 'cua-remote-mac' })
})

export const existing = defineFixture({
  width: 720,
  render: () => <CuaDriverPermissionSetup target={{ kind: 'local' }} />
})

export const settingsError = defineFixture({
  width: 720,
  setup() {
    window.api.developerPermissions.openSettings = async () => {
      throw new Error('System Settings could not open')
    }
  },
  render: () => guide({ kind: 'local' }),
  async interact() {
    const button = document.querySelector<HTMLButtonElement>('[role="dialog"] button')
    if (!button) {
      throw new Error('Cua Driver permission action is missing')
    }
    button.click()
    await Promise.resolve()
  }
})
