import { describe, expect, it } from 'vitest'
import { workerMentionToken } from '../../../../../../shared/bots/bot-worker-mention'
import {
  BOT_MENTION_NODE,
  WORKER_MENTION_NODE,
  promptLeafString,
  promptTextContent,
  restorePromptMentions
} from './native-chat-prompt-document-text'

describe('mention prompt pills', () => {
  it('turns a picked worker token into a pill and serializes it back', () => {
    const token = workerMentionToken({ dispatchId: 'ctx_abc123def456' })
    const document = promptTextContent(`ask ${token} to review`)
    const paragraph = document.content?.[0]?.content ?? []
    expect(paragraph).toEqual([
      { type: 'text', text: 'ask ' },
      { type: WORKER_MENTION_NODE, attrs: { name: 'abc123', id: 'ctx_abc123def456' } },
      { type: 'text', text: ' to review' }
    ])
    expect(
      paragraph.map((node) => promptLeafString(node.type, node.attrs, node.text)).join('')
    ).toBe(`ask ${token} to review`)
  })
  it('restores worker and bot pills from an adopted draft text node', () => {
    const workerToken = workerMentionToken({ dispatchId: 'ctx_abc123def456' })
    const botToken = '[Bot: Eng](bot:eng)'
    const document = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `ask ${botToken} then ${workerToken}` }]
        }
      ]
    }
    const restored = restorePromptMentions(document)
    const content = restored.content?.[0]?.content ?? []
    expect(content.map((node) => node.type)).toEqual([
      'text',
      BOT_MENTION_NODE,
      'text',
      WORKER_MENTION_NODE
    ])
    expect(content.map((node) => promptLeafString(node.type, node.attrs, node.text)).join('')).toBe(
      `ask ${botToken} then ${workerToken}`
    )
  })
})
