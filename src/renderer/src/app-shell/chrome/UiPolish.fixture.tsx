import { flushSync } from 'react-dom'
import { defineFixture } from '../../component-fixtures/component-fixture'
import SidebarNav from '@/components/sidebar/chrome/SidebarNav'
import SidebarToolbar from '@/components/sidebar/chrome/SidebarToolbar'
import { CodeModeToolbar } from '@/components/code-mode/CodeModeToolbar'
import { useCodeMode } from '@/components/code-mode/code-project-session'
import { NativeChatComposerWorkspace } from '@/components/native-chat/composer/controls/NativeChatComposerWorkspace'
import { NativeChatComposerToolbar } from '@/components/native-chat/composer/controls/NativeChatComposerToolbar'
import { NativeChatDictationButton } from '@/components/native-chat/composer/controls/NativeChatDictationButton'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'

const usage = {
  usedTokens: 25000,
  windowTokens: 100000,
  percentage: 25,
  estimated: false,
  rows: []
}
const noop = () => {}

function Preview(): React.JSX.Element {
  const code = useCodeMode((state) => state.visible)
  return (
    <div className="bg-background text-foreground">
      <div className={code ? 'titlebar' : 'titlebar-left'} />
      {code ? (
        <CodeModeToolbar>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
            /workspace/tavro
          </span>
          <Button variant="ghost">Refresh</Button>
        </CodeModeToolbar>
      ) : (
        <div className="w-64 bg-worktree-sidebar">
          <SidebarNav />
        </div>
      )}
      <div className="flex h-80">
        <div className="flex w-64 shrink-0 flex-col bg-worktree-sidebar">
          <SidebarToolbar />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-end p-4">
          <div data-composer-field="" className="rounded-xl border border-border p-3">
            <p className="pb-10 text-sm text-muted-foreground">Message Tavro</p>
            <NativeChatComposerToolbar
              left={[]}
              right={[
                { id: 'model', content: <span className="text-xs">GPT · Medium</span> },
                {
                  id: 'dictation',
                  content: (
                    <NativeChatDictationButton
                      disabled={false}
                      isDictating={false}
                      isHoldMode={false}
                      onToggle={noop}
                      onHoldStart={noop}
                      onHoldEnd={noop}
                    />
                  )
                }
              ]}
              primary={
                <Button size="icon" aria-label="Send">
                  ↑
                </Button>
              }
            />
          </div>
          <NativeChatComposerWorkspace terminalTabId="preview" contextUsage={usage} />
        </div>
      </div>
    </div>
  )
}

function fixture(code: boolean, surface?: 'settings' | 'account' | 'update' | 'context') {
  return defineFixture({
    width: 1000,
    setup: () => {
      useCodeMode.setState({ visible: code })
      useAppStore.setState((state) => ({
        settings: { ...getDefaultSettings('/fixture'), ...state.settings, botsEnabled: false }
      }))
      useAppStore.setState({
        updateStatus: { state: 'available', version: '2.0.0', changelog: null }
      })
    },
    render: () => <Preview />,
    interact: async (frame) => {
      const selectors = [
        '[data-sidebar-mode-brand]',
        '[data-sidebar-brand-title]',
        '[data-code-mode-slider]'
      ]
      const geometry = () =>
        selectors.map((selector) => {
          const element = frame.querySelector<HTMLElement>(selector)!
          const { x, y, width, height } = element.getBoundingClientRect()
          const css = getComputedStyle(element)
          return { x, y, width, height, fontSize: css.fontSize, fontWeight: css.fontWeight }
        })
      const before = geometry()
      flushSync(() => useCodeMode.setState({ visible: !code }))
      const after = geometry()
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        throw new Error(`Mode geometry moved: ${JSON.stringify({ before, after })}`)
      }
      flushSync(() => useCodeMode.setState({ visible: code }))
      frame.dataset.geometry = JSON.stringify(before)
      if (frame.querySelector('[data-composer-field] [data-native-chat-context-usage]')) {
        throw new Error('Context remains in input')
      }
      const mic = frame.querySelector<HTMLElement>('[data-composer-control="dictation"]')!
      if (getComputedStyle(mic).borderLeftWidth !== '0px') {
        throw new Error('Dictation separator remains')
      }
      const update = frame.querySelector<HTMLElement>('[data-sidebar-update-icon]')!
      if (!update.closest('[data-sidebar-settings-row]')) {
        throw new Error('Update is not in settings row')
      }
      if (surface) {
        const selector = {
          settings: '[data-sidebar-tavro-account-button]',
          account: '[data-sidebar-account-switcher]',
          update: '[data-sidebar-update-icon]',
          context: '[data-native-chat-context-usage]'
        }[surface]
        const trigger = frame.querySelector<HTMLButtonElement>(selector)
        if (!trigger) {
          throw new Error(`Missing ${surface} trigger`)
        }
        trigger.click()
        if (surface === 'update' && document.querySelector('[data-sidebar-settings-menu]')) {
          throw new Error('Update opened settings')
        }
        if (surface === 'account' && document.querySelector('[data-account-menu-item]')) {
          throw new Error('Account contains settings')
        }
      }
    }
  })
}

export const conversation = fixture(false)
export const code = fixture(true)
export const settings = fixture(false, 'settings')
export const accounts = fixture(false, 'account')
export const updates = fixture(false, 'update')
export const context = fixture(false, 'context')
