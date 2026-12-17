import { defineFixture } from '@/component-fixtures/component-fixture'
import { NativeChatLinkClickContext } from '../links/actions/native-chat-link-click-context'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatToolFilePill } from '../tools/lines/NativeChatToolFileTarget'
import '../antigravity/antigravity-chat-tokens.css'
import { NativeChatMarkdown } from './NativeChatMarkdown'

const ignoreLinkClick = (event: { preventDefault: () => void }): void => event.preventDefault()

export const fileLinks = defineFixture({
  width: 640,
  render: () => (
    <NativeChatLinkClickContext.Provider value={ignoreLinkClick}>
      <div className="native-chat-appearance flex flex-col items-start gap-4 bg-chat-canvas p-6 text-sm text-chat-foreground">
        <NativeChatMarkdown
          variant="document"
          content="入口在 [CodeModeHost.tsx](file:///repo/CodeModeHost.tsx#L42)，标题栏见 [TitlebarLeftControls.tsx](/repo/TitlebarLeftControls.tsx)。"
        />
        <NativeChatMarkdown
          variant="document"
          content="样式定义在 [`main.css`](src/main.css)，相关说明见 [开发文档](https://example.org)。"
        />
        <NativeChatAgentContext.Provider value="antigravity">
          <div data-native-chat-agent="antigravity" className="native-chat-appearance">
            <NativeChatMarkdown
              variant="document"
              content="已检查 [CodeModeHost.tsx](/repo/CodeModeHost.tsx) 和 [`main.css`](file:///repo/main.css)。"
            />
          </div>
        </NativeChatAgentContext.Provider>
        <NativeChatToolFilePill
          path="/repo/TitlebarLeftControls.tsx"
          label="TitlebarLeftControls.tsx"
        />
      </div>
    </NativeChatLinkClickContext.Provider>
  )
})
