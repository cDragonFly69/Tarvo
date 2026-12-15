import { afterEach, expect, it } from 'vitest'
import type { BotItemBotActor, BotItemOwnerActor } from './bot-items-input'
import { BotItemsStore } from './bot-items-store'

const BOT: BotItemBotActor = { kind: 'bot', botId: 'bot', chatId: 'home' }
const OWNER: BotItemOwnerActor = { kind: 'owner' }
const stores: BotItemsStore[] = []
afterEach(() => stores.splice(0).forEach((store) => store.dispose()))

it('replays a quota fallback status write once for the same requestId', () => {
  const store = BotItemsStore.open(':memory:')
  stores.push(store)
  const { uid } = store.add(
    {
      ownerBotId: BOT.botId,
      chatId: BOT.chatId,
      source: { kind: 'home', title: null },
      title: 'Ship it',
      status: 'working',
      links: []
    },
    BOT
  )
  store.usageLimitWait(uid, 'Codex usage resets Dec 15, 12:00 PM')
  expect(store.get(uid)!.status).toBe('waiting')
  const input = {
    uids: [uid],
    to: 'working' as const,
    comment: 'Quota fallback for worker "Ship it".',
    requestId: 'retry-1'
  }
  store.ownerStatus(input, OWNER)
  const second = store.ownerStatus(input, OWNER)
  expect(second.items[0]?.woke).toBe(false)
  const item = store.get(uid)!
  expect(item.status).toBe('working')
  expect(store.events(uid, 0, 100).filter((event) => event.kind === 'commented')).toHaveLength(1)
  expect(
    store
      .events(uid, 0, 100)
      .filter((event) => event.kind === 'status' && event.actor.kind === 'owner')
  ).toHaveLength(1)
  store.ownerStatus({ ...input, requestId: 'retry-2' }, OWNER)
  expect(store.events(uid, 0, 100).filter((event) => event.kind === 'commented')).toHaveLength(2)
})
