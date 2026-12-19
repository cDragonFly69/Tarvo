import { describe, expect, it, vi } from 'vitest'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { selectNativeChatModelOption } from './native-chat-session-option-set'

describe('selectNativeChatModelOption', () => {
  it('keeps the current effort when clearing a route back to the native model', async () => {
    const select = vi.fn(async () => {})
    const route = { app: 'antigravity' as const, providerId: `ccs-${'a'.repeat(64)}`, model: 'old' }
    const model: SessionOptionDescriptor = {
      id: 'model',
      label: 'Model',
      category: 'model',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'old',
        choices: [
          { value: 'old', label: 'Old' },
          { value: 'new', label: 'New' }
        ]
      }
    }
    await selectNativeChatModelOption({
      value: 'new',
      currentModel: 'old',
      picked: true,
      route,
      model,
      ccSwitch: {
        app: 'antigravity',
        selection: { route, canChange: true },
        select
      } as never,
      routeFor: vi.fn(() => route),
      effort: 'high',
      onPickModel: vi.fn(async () => {}),
      notePick: vi.fn()
    })
    expect(select).toHaveBeenCalledWith(null, 'new', true, 'high')
  })
})
