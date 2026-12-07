import { ArrowUp, Square, Play } from 'lucide-react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import { NativeChatComposerPrimaryButton } from './NativeChatComposerPrimaryButton'

export const states = defineFixture({
  width: 760,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  render: () => (
    <div className="flex flex-col gap-6 bg-background p-6 text-foreground">
      <div>
        <h2 className="text-base font-medium">任务控制</h2>
        <p className="mt-1 text-sm text-muted-foreground">暂停确认后，在原位置继续未完成的任务。</p>
      </div>
      <div className="grid grid-cols-6 gap-3">
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border/70 bg-card/50 p-4">
          <NativeChatComposerPrimaryButton actionState="send" disabled aria-label="发送（空草稿）">
            <ArrowUp className="size-4" strokeWidth={2.25} />
          </NativeChatComposerPrimaryButton>
          <span className="text-xs text-muted-foreground">发送 · 空</span>
        </div>
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border/70 bg-card/50 p-4">
          <NativeChatComposerPrimaryButton actionState="send" aria-label="发送（就绪）">
            <ArrowUp className="size-4" strokeWidth={2.25} />
          </NativeChatComposerPrimaryButton>
          <span className="text-xs text-muted-foreground">发送 · 就绪</span>
        </div>
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border/70 bg-card/50 p-4">
          <NativeChatComposerPrimaryButton actionState="stop" aria-label="暂停任务">
            <Square className="size-3.5 fill-current" />
          </NativeChatComposerPrimaryButton>
          <span className="text-xs text-muted-foreground">暂停任务</span>
        </div>
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border/70 bg-card/50 p-4">
          <NativeChatComposerPrimaryButton
            actionState="stopping"
            disabled
            aria-label="正在暂停…"
            aria-busy
          >
            <Square className="size-3.5 fill-current" />
          </NativeChatComposerPrimaryButton>
          <span className="text-xs text-muted-foreground">等待暂停确认</span>
        </div>
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border/70 bg-card/50 p-4">
          <NativeChatComposerPrimaryButton actionState="resume" aria-label="继续未完成任务">
            <Play className="size-4 fill-current" />
          </NativeChatComposerPrimaryButton>
          <span className="text-xs text-muted-foreground">继续任务</span>
        </div>
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border/70 bg-card/50 p-4">
          <NativeChatComposerPrimaryButton
            actionState="resuming"
            disabled
            aria-label="正在继续…"
            aria-busy
          >
            <Play className="size-4 fill-current" />
          </NativeChatComposerPrimaryButton>
          <span className="text-xs text-muted-foreground">等待继续确认</span>
        </div>
      </div>
    </div>
  )
})
