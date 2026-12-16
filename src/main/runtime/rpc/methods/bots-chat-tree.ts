import {
  BotChatSearch,
  BotChatsOwn,
  BotChatTreeRead
} from '../../../../shared/rpc-contract/bots-params'
import { readSharedBotChatTree, runtimeBotChatTreeHost } from '../../../bots/bot-chat-tree-host'
import { readBotOwnChatPanes } from '../../../bots/bot-own-chat-panes'
import { runtimeBotChatSearchHost, searchBotChats } from '../../../bots/bot-chat-search-host'
import { defineMethod } from '../core'
import { readBotWorkerRoutes } from '../../../bots/bot-worker-routes'
import { workerMentionStatus } from '../../../../shared/bots/bot-worker-mention'
import { readDispatchWorkers } from './orchestration/worker/session-workers-method'

export const BOT_CHAT_TREE_METHODS = [
  defineMethod({
    name: 'bots.chatTree',
    permission: 'workspace',
    params: BotChatTreeRead,
    handler: async (params, { runtime }) => {
      if (!params.workerMentions) {
        return readSharedBotChatTree(runtime, params)
      }
      const bot = runtime.bots.list().find((entry) => entry.id === params.botId)
      if (!bot) {
        throw new Error('bot_not_found')
      }
      await runtime.ensureStructuredAgentSessionHost()
      const workers = await readBotWorkerRoutes(
        runtime.botChatTreeIndex,
        bot,
        runtime.requireStore().getSettings()
      )
      const states = workers.length
        ? await readDispatchWorkers(
            runtime,
            workers.map((worker) => worker.dispatchId),
            { lostTerminalsEnded: true }
          ).catch(() => [])
        : []
      const stateById = new Map(states.map((worker) => [worker.dispatchId, worker]))
      return {
        chats: [],
        workspaceChats: {},
        workerMentions: workers.map((worker) => {
          const state = stateById.get(worker.dispatchId)
          return state ? { ...worker, status: workerMentionStatus(state) } : worker
        })
      }
    }
  }),
  // Each bot's own side chats, pane and title, so its row's line says what any of them is doing.
  defineMethod({
    name: 'bots.chats.own',
    permission: 'workspace',
    params: BotChatsOwn,
    handler: async (params, { runtime }) => ({
      chats: await readBotOwnChatPanes(runtimeBotChatTreeHost(runtime), params.botIds)
    })
  }),
  defineMethod({
    name: 'bots.chats.search',
    permission: 'workspace',
    params: BotChatSearch,
    handler: (params, { runtime }) => searchBotChats(runtimeBotChatSearchHost(runtime), params)
  })
]
