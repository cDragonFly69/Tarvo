// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => {
  type HarnessState = {
    unifiedTabsByWorktree: Record<string, unknown[]>
    groupsByWorktree: Record<string, { id: string; activeTabId: string | null }[]>
    activeGroupIdByWorktree: Record<string, string>
    activeView: string
    activePendingCreationId: string | null
    pendingWorktreeCreations: Record<string, unknown>
    setState: (patch: Partial<Omit<HarnessState, 'setState'>>) => void
  }
  const listeners = new Set<() => void>()
  const state: HarnessState = {
    unifiedTabsByWorktree: {},
    groupsByWorktree: {},
    activeGroupIdByWorktree: {},
    activeView: 'terminal',
    activePendingCreationId: null,
    pendingWorktreeCreations: {},
    setState: () => {}
  }
  state.setState = (patch) => {
    Object.assign(state, patch)
    for (const listener of listeners) {
      listener()
    }
  }
  return { state, listeners, mountedChatViews: new Set<string>() }
})

vi.mock('@/store', async () => {
  const React = await import('react')
  return {
    useAppStore: (selector: (state: typeof harness.state) => unknown) => {
      const [, force] = React.useReducer((value: number) => value + 1, 0)
      React.useEffect(() => {
        harness.listeners.add(force)
        return () => {
          harness.listeners.delete(force)
        }
      }, [])
      return selector(harness.state)
    }
  }
})

vi.mock('@/app-shell/appearance/window-backdrop', () => ({
  useWindowBackdropActive: () => false
}))

vi.mock('@/runtime/native-chat/session-ownership/structured-agent-session-owner', () => ({
  structuredAgentSessionOwnerForTab: () => 'local',
  structuredAgentSessionTargetForHost: () => ({ kind: 'local' })
}))

vi.mock('../../../tab-group/retained-pane/RetainedPaneHost', async () => {
  const React = await import('react')
  return {
    RetainedPaneHost: (props: {
      children?: React.ReactNode
      'data-structured-agent-session-overlay-tab-id'?: string
      'data-room-overlay-tab-id'?: string
    }) =>
      React.createElement(
        'div',
        {
          'data-retained-host': '',
          'data-overlay-tab-id':
            props['data-structured-agent-session-overlay-tab-id'] ??
            props['data-room-overlay-tab-id']
        },
        props.children
      )
  }
})

vi.mock('../../NativeChatView', async () => {
  const React = await import('react')
  function MockNativeChatView(props: { tabId: string }) {
    React.useEffect(() => {
      harness.mountedChatViews.add(props.tabId)
      return () => {
        harness.mountedChatViews.delete(props.tabId)
      }
    }, [props.tabId])
    return React.createElement('div', { 'data-chat-view': props.tabId })
  }
  return { default: MockNativeChatView }
})

vi.mock('../../../bots/BotGroupChat', async () => {
  const React = await import('react')
  return { BotGroupChat: () => React.createElement('div', { 'data-room-view': '' }) }
})

vi.mock('../../composer/editor/native-chat-composer-editor-owner', async () => {
  const React = await import('react')
  return {
    NativeChatComposerEditorOwner: (props: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, props.children)
  }
})

vi.mock('../../host-access/native-chat-host-outage-owner', async () => {
  const React = await import('react')
  return {
    NativeChatHostOutageOwner: (props: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, props.children)
  }
})

vi.mock('@/components/ui/activity-portal-container', async () => {
  const React = await import('react')
  return {
    ActivityPortalContainer: (props: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, props.children)
  }
})

vi.mock('../ownership/native-chat-pane-lifetime', async () => {
  const React = await import('react')
  return {
    NativeChatPaneLifetime: (props: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, props.children)
  }
})

import {
  MAX_RETAINED_INACTIVE_AGENT_SESSION_PANES,
  retainAgentSessionPaneIds
} from './agent-session-pane-retention'
import StructuredAgentSessionPaneOverlayLayer from './StructuredAgentSessionPaneOverlayLayer'

function tab(id: string, groupId = 'g') {
  return {
    id,
    entityId: `session-${id}`,
    groupId,
    worktreeId: 'wt',
    contentType: 'agent-session',
    agentSessionAgent: 'claude',
    executionHostId: 'local'
  }
}

function stateWith(activeTabId: string, tabs = ['a', 'b', 'c', 'd', 'e']) {
  return {
    unifiedTabsByWorktree: { wt: tabs.map((id) => tab(id)) },
    groupsByWorktree: { wt: [{ id: 'g', activeTabId }] },
    activeGroupIdByWorktree: { wt: 'g' },
    activeView: 'terminal',
    activePendingCreationId: null,
    pendingWorktreeCreations: {}
  }
}

beforeEach(() => {
  harness.mountedChatViews.clear()
  harness.state.setState({
    unifiedTabsByWorktree: {},
    groupsByWorktree: {},
    activeGroupIdByWorktree: {},
    activeView: 'terminal',
    activePendingCreationId: null,
    pendingWorktreeCreations: {}
  })
})

afterEach(cleanup)

describe('agent session pane retention', () => {
  it('keeps active panes and only the most recent inactive panes', () => {
    const first = retainAgentSessionPaneIds({
      tabIds: ['a', 'b', 'c', 'd', 'e'],
      activeTabIds: ['a'],
      previousRecentIds: []
    })
    expect(first.recentIds).toEqual(['a'])

    let recent = first.recentIds
    const switchTo = (id: string) => {
      const next = retainAgentSessionPaneIds({
        tabIds: ['a', 'b', 'c', 'd', 'e'],
        activeTabIds: [id],
        previousRecentIds: recent
      })
      recent = next.recentIds
      return next
    }
    switchTo('b')
    switchTo('c')
    expect(recent).toEqual(['c', 'b', 'a'])
    switchTo('d')
    expect(recent).toEqual(['d', 'c', 'b'])
    expect(
      [
        ...retainAgentSessionPaneIds({
          tabIds: ['a', 'b', 'c', 'd', 'e'],
          activeTabIds: ['d'],
          previousRecentIds: recent
        }).mountedIds
      ].sort()
    ).toEqual(['b', 'c', 'd'])

    // Closed tabs are pruned; multiple active groups all stay.
    const afterClose = retainAgentSessionPaneIds({
      tabIds: ['a', 'c', 'd', 'e'],
      activeTabIds: ['a', 'e'],
      previousRecentIds: ['d', 'c', 'b']
    })
    expect(afterClose.recentIds).toEqual(
      ['a', 'e', 'd', 'c'].slice(0, 2 + MAX_RETAINED_INACTIVE_AGENT_SESSION_PANES)
    )
  })

  it('unmounts the oldest inactive chat DOM after long session switching', () => {
    const tabs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']
    harness.state.setState(stateWith('a', tabs))
    const { container } = render(
      <StructuredAgentSessionPaneOverlayLayer worktreeId="wt" isWorktreeActive />
    )
    const mounted = () =>
      [...container.querySelectorAll<HTMLElement>('[data-chat-view]')]
        .map((node) => node.getAttribute('data-chat-view'))
        .sort()
    expect(mounted()).toEqual(['a'])
    for (const next of tabs.slice(1)) {
      act(() => {
        harness.state.setState(stateWith(next, tabs))
      })
    }
    expect(mounted()).toEqual(['j', 'k', 'l'])
    // Inactive panes keep only bounded retained DOM: hidden Activity effects are cleaned up and old
    // panes beyond the LRU window unmount completely.
    expect([...harness.mountedChatViews]).toEqual(['l'])
    expect(container.querySelectorAll('*').length).toBeLessThan(40)
  })
})
