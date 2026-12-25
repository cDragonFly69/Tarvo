import { beforeEach, describe, expect, it, vi } from 'vitest'

const { removeHandlerMock, handleMock, fromWebContentsMock, readSessionInspectorMock } = vi.hoisted(
  () => ({
    removeHandlerMock: vi.fn(),
    handleMock: vi.fn(),
    fromWebContentsMock: vi.fn(),
    readSessionInspectorMock: vi.fn()
  })
)

vi.mock('electron', () => ({
  BrowserWindow: {
    fromWebContents: fromWebContentsMock
  },
  ipcMain: {
    removeHandler: removeHandlerMock,
    handle: handleMock
  }
}))

vi.mock('../../usage/session-inspector-client', () => ({
  readSessionInspector: readSessionInspectorMock
}))

import { registerSessionInspectorHandlers } from './session-inspector'

describe('registerSessionInspectorHandlers', () => {
  beforeEach(() => {
    removeHandlerMock.mockReset()
    handleMock.mockReset()
    fromWebContentsMock.mockReset()
    readSessionInspectorMock.mockReset()
  })

  it('removes any existing handler before registering and rejects non-window senders', async () => {
    registerSessionInspectorHandlers()
    expect(removeHandlerMock).toHaveBeenCalledWith('usage:getSessionInspector')
    expect(handleMock).toHaveBeenCalledTimes(1)

    const handler = handleMock.mock.calls[0]?.[1] as (
      event: { sender: unknown },
      query: unknown
    ) => Promise<{ notice?: string }>

    fromWebContentsMock.mockReturnValue(null)
    const denied = await handler({ sender: {} }, { transcriptPath: '/etc/hosts' })
    expect(denied.notice).toBe('unauthorized')
    expect(readSessionInspectorMock).not.toHaveBeenCalled()

    fromWebContentsMock.mockReturnValue({ isDestroyed: () => false })
    readSessionInspectorMock.mockResolvedValue({ providerLabel: 'Claude' })
    const allowed = await handler({ sender: {} }, { provider: 'claude' })
    expect(allowed).toEqual({ providerLabel: 'Claude' })
    expect(readSessionInspectorMock).toHaveBeenCalledWith({ provider: 'claude' })
  })
})
