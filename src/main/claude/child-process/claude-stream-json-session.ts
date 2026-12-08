import type * as ClaudeAgentSdk from '@anthropic-ai/claude-agent-sdk'
import type { ProviderProcessSpawner } from '../../provider-process/provider-process-spawn'
import type {
  ClaudeStreamJsonLaunch,
  ClaudeStreamJsonConnectionHandlers
} from '../claude-stream-json-connection'
import type { resolveClaudeStreamJsonLaunchOptions } from './claude-stream-json-launch-options'
import { createClaudeCodeProcessSpawn } from './claude-agent-sdk-process-spawn'
import { createClaudeUserMessageQueue } from '../sdk-transport/claude-agent-sdk-user-message-queue'

export async function startClaudeStreamJsonSession(
  launch: ClaudeStreamJsonLaunch,
  handlers: ClaudeStreamJsonConnectionHandlers,
  spawnImpl: ProviderProcessSpawner,
  query: typeof ClaudeAgentSdk.query,
  onStdout: (chunk: Buffer | string) => void,
  resolved: Awaited<ReturnType<typeof resolveClaudeStreamJsonLaunchOptions>>
) {
  const spawner = createClaudeCodeProcessSpawn(
    spawnImpl,
    process.platform,
    { ...launch, prefixArgs: resolved.prefixArgs },
    onStdout
  )
  const inbox = createClaudeUserMessageQueue()
  let disposal: Promise<void> | undefined
  const dispose = (): Promise<void> =>
    (disposal ??= (resolved.dispose?.() ?? Promise.resolve()).catch((error) => {
      console.error('[claude-stream-json] Could not remove temporary route settings', error)
    }))
  try {
    const session = query({
      prompt: inbox.messages,
      options: {
        ...resolved.options,
        cwd: launch.cwd,
        env: resolved.env,
        pathToClaudeCodeExecutable: launch.pathToClaudeCodeExecutable,
        spawnClaudeCodeProcess: spawner.spawn,
        ...(handlers.canUseTool ? { canUseTool: handlers.canUseTool } : {}),
        ...(handlers.onUserDialog ? { onUserDialog: handlers.onUserDialog } : {})
      }
    })
    const managed = spawner.managed
    if (!managed) {
      session.close()
      throw new Error('the claude agent SDK returned without spawning a child')
    }
    managed.onExit(() => {
      void dispose()
    })
    return { session, spawner, managed, child: managed.child, inbox, dispose }
  } catch (error) {
    await spawner.managed?.terminateTree()
    await dispose()
    throw error
  }
}
