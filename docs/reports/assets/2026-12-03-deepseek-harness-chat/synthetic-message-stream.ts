export function syntheticMessageStream(model: unknown, tool: boolean, marker: string): string {
  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`
  const block = tool
    ? { type: 'tool_use', id: 'call_permission', name: 'bash', input: {} }
    : { type: 'text', text: '' }
  const delta = tool
    ? {
        type: 'input_json_delta',
        partial_json: JSON.stringify({
          description: 'Create isolated permission test marker',
          command: `printf approved > ${quote(marker)}`,
          sandbox_permissions: 'danger-full-access',
          justification: 'Verify that Tavro must answer a one-shot permission request.'
        })
      }
    : { type: 'text_delta', text: 'TAVRO_DSH_REPLY_OK' }
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 0 }
      }
    },
    { type: 'content_block_start', index: 0, content_block: block },
    { type: 'content_block_delta', index: 0, delta },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 }
    },
    { type: 'message_stop' }
  ]
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
}
