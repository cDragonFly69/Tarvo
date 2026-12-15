import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { isAbsolute } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import type { CodeServerCommand } from '../../shared/code-workbench/code-server-api'
import { isCodeServerRecord } from './code-server-validation'
import { rustAcceptsCodeBridgeUpgrade } from './rust-code-workbench-client'

const COMMAND_TIMEOUT_MS = 30_000
const CONNECTION_TIMEOUT_MS = 30_000
const MAX_BRIDGE_MESSAGE_BYTES = 16_384
const MAX_FOLDER_PATH_LENGTH = 8_192

export type CodeExtensionState = {
  dirtyCount: number | null
  dirtyFiles?: string[]
  error?: string
}
export type CodeExtensionBridge = {
  url: string
  command: (command: CodeServerCommand) => Promise<void>
  expectConnection: () => void
  close: () => Promise<void>
}

export function acceptsCodeBridgeUpgrade(
  url: string | undefined,
  origin: string | undefined,
  token: string
): boolean {
  return rustAcceptsCodeBridgeUpgrade(url, origin, token)
}

export async function createCodeExtensionBridge(
  root: string,
  onState: (state: CodeExtensionState) => void,
  onOpenFolder: (path: string) => void
): Promise<CodeExtensionBridge> {
  const token = randomBytes(32).toString('hex')
  const server = createServer((_request, response) => {
    response.writeHead(404).end()
  })
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_BRIDGE_MESSAGE_BYTES })
  const pending = new Map<
    string,
    { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  let current: WebSocket | null = null
  let ready = false
  let closing = false
  let closePromise: Promise<void> | undefined
  let connectionTimer: ReturnType<typeof setTimeout> | undefined
  const rejectPending = (message: string): void => {
    for (const item of pending.values()) {
      clearTimeout(item.timer)
      item.reject(new Error(message))
    }
    pending.clear()
  }
  const unknown = (message: string): void => {
    ready = false
    rejectPending(message)
    onState({ dirtyCount: null, error: message })
  }
  const expectConnection = (): void => {
    if (ready || closing || connectionTimer) {
      return
    }
    connectionTimer = setTimeout(() => {
      connectionTimer = undefined
      unknown(
        'The Code extension did not connect. Unsaved state is unknown. Restart Code to reconnect.'
      )
    }, CONNECTION_TIMEOUT_MS)
  }
  sockets.on('connection', (socket) => {
    current = socket
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      if (current !== socket) {
        return
      }
      current = null
      if (!closing) {
        unknown('The Code extension disconnected. Unsaved state is unknown.')
      }
    })
    socket.on('message', (bytes) => {
      let value: unknown
      try {
        value = JSON.parse(bytes.toString())
      } catch {
        unknown('The Code extension sent an invalid message.')
        socket.close(1008)
        return
      }
      if (!isCodeServerRecord(value)) {
        unknown('The Code extension sent an invalid message.')
        socket.close(1008)
        return
      }
      const message = value
      if (message.type === 'state') {
        const dirtyCount = message.dirtyCount
        const dirtyFiles = message.dirtyFiles
        if (
          message.root !== root ||
          (dirtyCount !== null &&
            (typeof dirtyCount !== 'number' || !Number.isSafeInteger(dirtyCount) || dirtyCount < 0))
        ) {
          unknown(
            'Open another folder using the Tavro title bar. Code workspace ownership changed.'
          )
          return
        }
        if (
          dirtyFiles !== undefined &&
          (!Array.isArray(dirtyFiles) ||
            dirtyCount === null ||
            dirtyFiles.length > Math.min(dirtyCount, 10) ||
            dirtyFiles.some(
              (label) =>
                typeof label !== 'string' ||
                !label.length ||
                label.length > 160 ||
                /[\p{Cc}\p{Cf}]/u.test(label)
            ))
        ) {
          unknown('The Code extension sent an invalid unsaved file list.')
          return
        }
        ready = dirtyCount !== null
        if (ready) {
          clearTimeout(connectionTimer)
          connectionTimer = undefined
        }
        onState({
          dirtyCount,
          ...(dirtyFiles === undefined ? {} : { dirtyFiles: dirtyFiles as string[] })
        })
      } else if (message.type === 'error') {
        unknown(
          typeof message.error === 'string'
            ? message.error.slice(0, 2_048)
            : 'The Code workspace is unavailable.'
        )
      } else if (message.type === 'openFolder') {
        if (!ready || closing || current !== socket) {
          return
        }
        const path = message.path
        if (
          message.root !== root ||
          typeof path !== 'string' ||
          !isAbsolute(path) ||
          path.includes('\0') ||
          path.length > MAX_FOLDER_PATH_LENGTH
        ) {
          unknown('The Code extension requested an invalid workspace folder.')
          return
        }
        onOpenFolder(path)
      } else if (message.type === 'reply' && typeof message.id === 'string') {
        const item = pending.get(message.id)
        if (!item || typeof message.ok !== 'boolean') {
          return
        }
        pending.delete(message.id)
        clearTimeout(item.timer)
        if (message.ok) {
          item.resolve()
        } else {
          item.reject(
            new Error(
              typeof message.error === 'string'
                ? message.error.slice(0, 2_048)
                : 'The Code command failed.'
            )
          )
        }
      }
    })
  })
  server.on('upgrade', (request, socket, head) => {
    if (
      closing ||
      current ||
      !acceptsCodeBridgeUpgrade(request.url, request.headers.origin, token)
    ) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, request))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('Could not bind the local Code extension bridge.')
  }
  server.on('error', () => unknown('The local Code extension bridge failed.'))
  return {
    url: `ws://127.0.0.1:${address.port}/${token}`,
    expectConnection,
    command(command) {
      if (!ready || current?.readyState !== WebSocket.OPEN || closing) {
        return Promise.reject(new Error('The Code extension is not ready.'))
      }
      const id = randomUUID()
      const socket = current
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error('The Code command timed out.'))
        }, COMMAND_TIMEOUT_MS)
        pending.set(id, { resolve, reject, timer })
        socket.send(JSON.stringify({ type: 'command', id, command }), (error) => {
          if (error && pending.delete(id)) {
            clearTimeout(timer)
            reject(new Error('The Code extension disconnected before accepting the command.'))
          }
        })
      })
    },
    close() {
      return (closePromise ??= new Promise<void>((resolve, reject) => {
        closing = true
        clearTimeout(connectionTimer)
        ready = false
        rejectPending('The Code workspace closed.')
        for (const socket of sockets.clients) {
          socket.terminate()
        }
        sockets.close()
        server.close((error) => (error ? reject(error) : resolve()))
        server.closeAllConnections()
      }))
    }
  }
}
