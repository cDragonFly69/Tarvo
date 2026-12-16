import { defineFixture } from '../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { NativeChatAgentContext } from './native-chat-agent-context'
import { NativeChatLinkClickContext } from './links/actions/native-chat-link-click-context'
import { NativeChatMarkdown } from './markdown/NativeChatMarkdown'
import { NativeChatUserBubble } from './messages/rows/NativeChatUserBubble'
import { NativeChatToolLine } from './tools/lines/NativeChatToolLine'
import { WorkerMentionChip } from './WorkerMentionChip'

const preventNavigation = (event: React.MouseEvent): void => event.preventDefault()

export const transcript = defineFixture({
  width: 610,
  setup: () => {
    void setRendererUiLanguage('zh')
  },
  render: () => (
    <NativeChatLinkClickContext.Provider value={preventNavigation}>
      <div className="native-chat-appearance flex flex-col gap-4 bg-background p-5 text-sm text-foreground">
        <NativeChatUserBubble className="self-end">
          <NativeChatMarkdown
            variant="document"
            content="请 [Worker: codex · gpt-6.3-astra (medium)](worker:ctx_demo) 检查部署脚本。"
          />
        </NativeChatUserBubble>
        <NativeChatAgentContext.Provider value="antigravity">
          <NativeChatToolLine
            block={{
              type: 'tool-call',
              name: 'Read',
              state: 'completed',
              input: { file_path: 'deploy-to-nas.sh', start_line: 1, end_line: 160 }
            }}
          />
        </NativeChatAgentContext.Provider>
        <NativeChatMarkdown
          variant="document"
          content="[Worker: Claude · Sonnet (high)](worker:ctx_review) 已完成复核。"
        />
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
          {['Codex', 'Claude', 'Antigravity', 'DeepSeek', 'Grok'].map((name) => (
            <WorkerMentionChip key={name} name={name} id={`ctx_${name}`} selected={false} />
          ))}
        </div>
      </div>
    </NativeChatLinkClickContext.Provider>
  ),
  interact: async (frame) => {
    await setRendererUiLanguage('zh')
    const links = frame.querySelectorAll('a[href^="worker:"]')
    if (links.length !== 2 || getComputedStyle(links[0]).textDecorationLine !== 'none') {
      throw new Error('Worker links missing or underlined')
    }
  }
})
