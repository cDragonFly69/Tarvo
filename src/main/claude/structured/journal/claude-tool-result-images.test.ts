import { expect, it } from 'vitest'
import { claudeToolResults, readClaudeMessageEnvelope } from './claude-structured-item-translation'

it('reads the pixels a tool result carries beside its text', () => {
  const envelope = readClaudeMessageEnvelope({
    type: 'user',
    session_id: 's',
    uuid: 'u',
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'read',
          content: [
            { type: 'text', text: 'a.png' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
            { type: 'image', source: { type: 'url', url: 'https://example.com/b.png' } }
          ]
        },
        { type: 'tool_result', tool_use_id: 'bash', content: 'ok' }
      ]
    }
  })
  expect(envelope && claudeToolResults(envelope)).toEqual([
    {
      toolUseId: 'read',
      output: 'a.png',
      failed: false,
      images: [{ mimeType: 'image/png', data: 'AAAA' }]
    },
    { toolUseId: 'bash', output: 'ok', failed: false, images: [] }
  ])
})
