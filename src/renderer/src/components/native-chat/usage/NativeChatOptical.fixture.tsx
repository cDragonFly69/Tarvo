import { createRef } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { NativeChatContextUsageRing } from './NativeChatContextUsageRing'
import { NativeChatComposerMascot } from '../composer/controls/NativeChatComposerMascot'
import { ModelPicker, ModelPickerItem } from '@/components/ui/model-picker'
import '@/app-shell/appearance/optical-chat-effects.css'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { useAppStore } from '@/store/index'

function Preview({ children }: { children: React.ReactNode }): React.JSX.Element {
  const enabled = useAppStore((s) => s.settings?.nativeChatOpticalEffects !== false)
  return (
    <div
      data-optical-chat={String(enabled)}
      className="space-y-6 bg-background p-6 text-foreground"
    >
      {children}
    </div>
  )
}

export const optical = defineFixture({
  width: 540,
  render: () => (
    <Preview>
      <div className="relative pt-6">
        <NativeChatComposerMascot agent="codex" />
        <div className="native-chat-composer-card rounded-xl border p-4">
          <p className="mb-3 text-sm">Tavro · Optical workspace</p>
          <div className="flex items-center gap-3">
            {[0, 42, 94, 100].map((percentage) => (
              <NativeChatContextUsageRing
                key={percentage}
                usage={{
                  usedTokens: percentage * 2000,
                  windowTokens: 200000,
                  percentage,
                  estimated: false,
                  rows: []
                }}
              />
            ))}
            <span className="text-xs text-muted-foreground">0% · 42% · 94% · 100%</span>
          </div>
        </div>
      </div>
      <ModelPicker
        searchRef={createRef<HTMLInputElement>()}
        searchLabel="Models"
        query=""
        onQueryChange={() => {}}
        fillHeight={false}
        busy={false}
        filter={() => 1}
      >
        <ModelPickerItem
          value="fixture-model"
          label="Fixture model"
          description="Presentation sample"
          current
        />
        <ModelPickerItem
          value="fixture-other"
          label="Another model"
          description="Presentation sample"
          current={false}
        />
      </ModelPicker>
    </Preview>
  )
})

export const classic = defineFixture({
  ...optical,
  store: {
    settings: {
      ...getDefaultSettings('/fixture'),
      nativeChatOpticalEffects: false,
      nativeChatPixelCompanion: false
    }
  },
  interact: (frame) => {
    if (frame.querySelector('.native-chat-context-vial, [data-composer-mascot]')) {
      throw new Error('Classic appearance must hide the vial and companion')
    }
  }
})

export const details = defineFixture({
  ...optical,
  interact: (frame) => {
    const trigger = frame.querySelector<HTMLButtonElement>('[data-native-chat-context-usage="94"]')
    if (!trigger) {
      throw new Error('Critical context trigger missing')
    }
    trigger.click()
  }
})

export const greeting = defineFixture({
  ...optical,
  interact: (frame) => {
    const companion = frame.querySelector<HTMLButtonElement>('[data-composer-mascot-button]')
    if (!companion) {
      throw new Error('Companion missing')
    }
    companion.click()
  }
})
