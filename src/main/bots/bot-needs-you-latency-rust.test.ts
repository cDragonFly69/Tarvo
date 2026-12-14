import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  botItemsChangeScope,
  readBotChangeScopeWithItems,
  type BotChangeScope
} from '../../shared/bots/bot-change-scope'
import { BotChangeNotices } from './bot-change-notices'
import { createRustBotProjectionClient } from './rust-bot-projection-client'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

describe('Needs you end-to-end latency via real tavro-rust bot_projection', () => {
  it('flushes needs_you immediately (< 50ms) even during an active 500ms quiet window', async () => {
    const client = createRustBotProjectionClient(rustBinaryPath)
    // Warm the persistent Rust NDJSON worker before timing the fast-path.
    const warmup = await client.reduceBotChangeNotices([{ botIds: ['warm'], kinds: ['status'] }])
    expect(warmup.urgent).toBe(false)
    expect(warmup.flushImmediately).toBe(false)

    const emitted: { scope: BotChangeScope; atMs: number }[] = []
    let resolveUrgent!: (entry: { scope: BotChangeScope; atMs: number }) => void
    const urgentReceived = new Promise<{ scope: BotChangeScope; atMs: number }>((resolve) => {
      resolveUrgent = resolve
    })

    const notices = new BotChangeNotices({
      hasBots: () => true,
      delayMs: 500,
      useRustProjection: true,
      reduceBatch: (scopes) => client.reduceBotChangeNotices(scopes),
      emit: (scope) => {
        const entry = { scope, atMs: performance.now() }
        emitted.push(entry)
        if (scope.urgent) {
          resolveUrgent(entry)
        }
      }
    })

    try {
      // 1. Trigger a normal non-urgent change and wait for it to emit so we enter the 500ms quiet window.
      notices.changed({ botIds: ['bot-1'], kinds: ['workers'] })
      await new Promise<void>((resolve) => setTimeout(resolve, 25))
      expect(emitted.length).toBeGreaterThanOrEqual(1)

      // 2. Now while inside the 500ms quiet window, write a `needs_you` item status change.
      const startedAt = performance.now()
      const scope = botItemsChangeScope([
        { uid: 'item-urgent-1', ownerBotId: 'bot-1', status: 'needs_you' }
      ])
      expect(scope?.urgent).toBe(true)
      expect(scope?.bypassReadInterval).toBe(true)
      notices.changed(scope!)

      const delivered = await urgentReceived
      const elapsedMs = delivered.atMs - startedAt

      expect(delivered.scope.urgent).toBe(true)
      expect(delivered.scope.bypassReadInterval).toBe(true)
      expect(delivered.scope.kinds).toContain('items')
      expect(elapsedMs).toBeLessThan(50)

      // 3. Verify preload scope reader preserves urgent + bypassReadInterval even for unscoped notices.
      const parsed = readBotChangeScopeWithItems({ urgent: true, bypassReadInterval: true })
      expect(parsed?.urgent).toBe(true)
      expect(parsed?.bypassReadInterval).toBe(true)
    } finally {
      notices.dispose()
      client.dispose()
    }
  })
})
