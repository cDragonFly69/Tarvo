import { defineFixture } from '@/component-fixtures/component-fixture'
import { FileLanguageIcon } from '@/components/icons/FileLanguageIcon'
import { NativeChatLinkClickContext } from '../../links/actions/native-chat-link-click-context'
import { NativeChatMarkdown } from '../../markdown/NativeChatMarkdown'
import { NativeChatToolFilePill } from './NativeChatToolFileTarget'

const ignoreLinkClick = (event: { preventDefault: () => void }): void => event.preventDefault()

export const toolVsMarkdown = defineFixture({
  width: 640,
  render: () => (
    <NativeChatLinkClickContext.Provider value={ignoreLinkClick}>
      <div className="native-chat-appearance flex flex-col items-start gap-3 bg-chat-canvas p-6 text-sm text-chat-foreground">
        <div
          data-fixture-tool-row=""
          className="group/tool-line flex min-h-6.5 w-full items-center gap-1.5 px-1.5 text-sm"
        >
          <span className="shrink-0 text-xs font-medium text-chat-foreground-faint">已读取</span>
          <NativeChatToolFilePill
            path="/repo/src/bot-item-status-name.ts"
            label="bot-item-status-name.ts"
            icon={
              <FileLanguageIcon
                filePath="/repo/src/bot-item-status-name.ts"
                className="size-3 shrink-0 text-muted-foreground transition-colors group-hover/tool-line:text-foreground"
              />
            }
          />
        </div>
        <div
          data-fixture-tool-row=""
          className="group/tool-line flex min-h-6.5 w-full items-center gap-1.5 px-1.5 text-sm"
        >
          <span className="shrink-0 text-xs font-medium text-chat-foreground-faint">已编辑</span>
          <NativeChatToolFilePill
            path="/repo/tmp-review-item176-spec.md"
            label="tmp-review-item176-spec.md"
          />
        </div>
        <NativeChatMarkdown
          variant="document"
          content="结果见 [bot-item-status-name.ts](/repo/src/bot-item-status-name.ts) 与 [`tmp-review-item176-spec.md`](/repo/tmp-review-item176-spec.md)，说明见 [开发文档](https://example.org)。"
        />
      </div>
    </NativeChatLinkClickContext.Provider>
  )
})
