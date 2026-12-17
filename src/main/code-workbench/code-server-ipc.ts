import { registerDatabaseHandlers } from './database-ipc'
import {
  app,
  BrowserWindow,
  ipcMain,
  webFrameMain,
  type IpcMainInvokeEvent,
  type Event,
  type WebContentsWillFrameNavigateEventParams
} from 'electron'
import { join } from 'node:path'
import runtimePin from '../../../config/code-server-runtime.json'
import { codeServerFrameName } from '../../shared/code-workbench/code-server-api'
import type { Store } from '../persistence/loading-store/store'
import type { TavroRuntimeService } from '../runtime/tavro-runtime'
import { isTrustedUIRenderer } from '../ipc/ui'
import {
  resolveLocalProjectRuntimeForWorktreeId,
  type ProjectRuntimeResolutionStore
} from '../workspaces/execution-host/local-project-runtime-resolution'
import { resolveForkedChildEntryPathAsync } from '../worker-threads/forked-child-entry-path'
import { ManagedCodeSession } from './code-server-session'
import { CodeServerOwner } from './code-server-manager'
import { observeCodeWorkbenchTheme } from './code-server-theme-observer'
import { observeCodeConversationSlot } from './code-conversation-slot-observer'
import {
  authorizeCodeServerWorkspace,
  codeSessionId,
  isCodeWorkspaceNavigation,
  parseCodeServerCommand,
  parseCodeServerOpenRequest
} from './code-server-validation'

const owners = new Map<number, { owner: CodeServerOwner; retire: () => Promise<void> }>()
const retiring = new Set<Promise<void>>()
let shuttingDown = false

export async function registerCodeServerHandlers(
  store: ProjectRuntimeResolutionStore & Pick<Store, 'getProfileStorageDirectory'>,
  runtime: Pick<TavroRuntimeService, 'resolveRuntimeFileTarget'>
): Promise<void> {
  const supervisorEntry = await resolveForkedChildEntryPathAsync(
    'code-server-supervisor-entry.js',
    app.getAppPath(),
    app.isPackaged
  )
  registerDatabaseHandlers()
  const getOwner = (event: IpcMainInvokeEvent): CodeServerOwner => {
    const sender = event.sender
    const frame = event.senderFrame
    const window = BrowserWindow.fromWebContents(sender)
    if (
      shuttingDown ||
      !frame ||
      frame !== sender.mainFrame ||
      !isTrustedUIRenderer(sender) ||
      !window
    ) {
      throw new Error('Only the trusted desktop window can own a Code workspace.')
    }
    const previous = owners.get(sender.id)
    if (previous) {
      return previous.owner
    }

    let alive = true
    const isCurrent = (): boolean =>
      alive &&
      !sender.isDestroyed() &&
      !window.isDestroyed() &&
      sender.mainFrame === frame &&
      isTrustedUIRenderer(sender)
    const owner = new CodeServerOwner({
      isCurrent,
      authorize: (input) => {
        const execution = resolveLocalProjectRuntimeForWorktreeId(store, input.worktreeId)
        if (
          execution?.status === 'repair-required' ||
          (execution?.status === 'resolved' && execution.runtime.kind === 'wsl')
        ) {
          throw new Error('The full Code workbench requires a native local workspace.')
        }
        return authorizeCodeServerWorkspace(input, (selector) =>
          runtime.resolveRuntimeFileTarget(selector)
        )
      },
      create: (input) => {
        const session = new ManagedCodeSession(
          input,
          {
            supervisorEntry,
            runtimeDirectory: app.isPackaged
              ? join(process.resourcesPath, runtimePin.packagedDirectory)
              : join(app.getAppPath(), runtimePin.runtimeDirectory),
            extensionDirectory: app.isPackaged
              ? join(process.resourcesPath, 'code-workbench-extension')
              : join(app.getAppPath(), 'resources', 'code-workbench-extension'),
            profileDirectory: store.getProfileStorageDirectory()
          },
          sender.session.cookies,
          (state) => {
            if (
              isCurrent() &&
              (!owner.current || owner.current.input.sessionId === state.sessionId)
            ) {
              sender.send('codeServer:stateChanged', state)
            }
          },
          (path) => {
            if (
              isCurrent() &&
              owner.current === session &&
              session.state.phase === 'ready' &&
              session.state.dirtyCount === 0
            ) {
              sender.send('codeServer:open-folder-requested', {
                sessionId: input.sessionId,
                path
              })
            }
          }
        )
        return session
      }
    })
    const retire = (): Promise<void> => {
      if (!alive) {
        return owner.retire()
      }
      alive = false
      if (owners.get(sender.id)?.owner === owner) {
        owners.delete(sender.id)
      }
      window.removeListener('closed', retired)
      sender.removeListener('destroyed', retired)
      sender.removeListener('render-process-gone', retired)
      sender.removeListener('did-frame-navigate', navigationCommitted)
      sender.removeListener('will-frame-navigate', navigationRequested)
      sender.removeListener('did-frame-finish-load', frameLoaded)
      const pending = owner.retire()
      retiring.add(pending)
      void pending.then(
        () => retiring.delete(pending),
        (error) => {
          retiring.delete(pending)
          console.error('[code-workbench] Window cleanup failed:', error)
        }
      )
      return pending
    }
    const retired = (): void => {
      void retire()
    }
    const navigationCommitted = (
      _navigation: Event,
      _url: string,
      _responseCode: number,
      _responseText: string,
      isMainFrame: boolean
    ): void => {
      if (isMainFrame) {
        retired()
      }
    }
    const navigationRequested = (
      navigation: Event<WebContentsWillFrameNavigateEventParams>
    ): void => {
      const session = owner.current
      if (
        !isCurrent() ||
        !session?.origin ||
        navigation.isMainFrame ||
        !navigation.frame ||
        navigation.frame.parent !== frame
      ) {
        return
      }
      let next: URL
      let currentOrigin: string | undefined
      try {
        next = new URL(navigation.url)
        // Electron reports an empty URL until a newly mounted iframe first commits.
        const currentUrl = navigation.frame.url
        if (currentUrl && currentUrl !== 'about:blank') {
          currentOrigin = new URL(currentUrl).origin
        }
      } catch {
        navigation.preventDefault()
        return
      }
      if (
        navigation.frame.name !== codeServerFrameName(session.input.sessionId) &&
        currentOrigin !== session.origin &&
        next.origin !== session.origin
      ) {
        return
      }
      if (isCodeWorkspaceNavigation(next.href, session.origin, session.input.root)) {
        return
      }
      navigation.preventDefault()
      session.notice('Save all files, then open a single folder from the Tavro title bar.')
    }
    const frameLoaded = (
      _event: Event,
      isMainFrame: boolean,
      processId: number,
      routingId: number
    ): void => {
      const session = owner.current
      if (isMainFrame || !isCurrent() || !session?.origin) {
        return
      }
      const codeFrame = webFrameMain.fromId(processId, routingId)
      if (
        !codeFrame ||
        codeFrame.parent !== frame ||
        codeFrame.name !== codeServerFrameName(session.input.sessionId) ||
        !isCodeWorkspaceNavigation(codeFrame.url, session.origin, session.input.root)
      ) {
        return
      }
      void observeCodeWorkbenchTheme(
        codeFrame,
        session.input.sessionId,
        new URL(frame.url).origin
      ).catch((error: unknown) => {
        if (isCurrent() && owner.current === session) {
          console.error('[code-workbench] Theme synchronization failed:', error)
        }
      })
      void observeCodeConversationSlot(
        codeFrame,
        session.input.sessionId,
        new URL(frame.url).origin
      ).catch((error: unknown) => {
        if (isCurrent() && owner.current === session) {
          console.error('[code-workbench] Conversation view synchronization failed:', error)
        }
      })
    }
    window.once('closed', retired)
    sender.once('destroyed', retired)
    sender.once('render-process-gone', retired)
    sender.on('did-frame-navigate', navigationCommitted)
    sender.on('will-frame-navigate', navigationRequested)
    sender.on('did-frame-finish-load', frameLoaded)
    owners.set(sender.id, { owner, retire })
    return owner
  }
  ipcMain.handle('codeServer:open', async (event, input: unknown) => {
    const owner = getOwner(event)
    const request = parseCodeServerOpenRequest(input)
    try {
      return await owner.open(request)
    } catch (error) {
      if (
        !owner.current &&
        !event.sender.isDestroyed() &&
        event.senderFrame === event.sender.mainFrame &&
        isTrustedUIRenderer(event.sender) &&
        owners.get(event.sender.id)?.owner === owner
      ) {
        event.sender.send('codeServer:stateChanged', {
          sessionId: request.sessionId,
          root: request.root,
          phase: 'failed',
          dirtyCount: 0,
          error: error instanceof Error ? error.message : 'Code workspace authorization failed.'
        })
      }
      throw error
    }
  })
  ipcMain.handle('codeServer:command', (event, sessionId: unknown, command: unknown) =>
    getOwner(event).command(codeSessionId(sessionId), parseCodeServerCommand(command))
  )
  ipcMain.handle('codeServer:recover', (event, sessionId: unknown) =>
    getOwner(event).recover(codeSessionId(sessionId))
  )
  ipcMain.handle('codeServer:close', (event, sessionId: unknown) =>
    getOwner(event).close(codeSessionId(sessionId))
  )
}

export async function shutdownCodeServers(): Promise<void> {
  shuttingDown = true
  const pending = [...owners.values()].map(({ retire }) => retire())
  const results = await Promise.allSettled([...pending, ...retiring])
  const errors = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
  if (errors.length) {
    throw new AggregateError(errors, 'Code workspace cleanup failed.')
  }
}
