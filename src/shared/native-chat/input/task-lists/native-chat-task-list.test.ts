import { describe, expect, it } from 'vitest'
import { nativeChatTaskListTool, normalizeNativeChatTaskList } from './native-chat-task-list'

describe('nativeChatTaskList multi-provider normalization', () => {
  it('maps todo_write, write_todos, and update_steps to canonical task list tools', () => {
    expect(nativeChatTaskListTool('TodoWrite')).toBe('todowrite')
    expect(nativeChatTaskListTool('todo_write')).toBe('todowrite')
    expect(nativeChatTaskListTool('write_todos')).toBe('todowrite')
    expect(nativeChatTaskListTool('update_plan')).toBe('update_plan')
    expect(nativeChatTaskListTool('update_steps')).toBe('update_plan')
    expect(nativeChatTaskListTool('read_file')).toBeNull()
  })

  it('normalizes Antigravity update_steps payloads with done/in_progress/pending/skipped', () => {
    const list = normalizeNativeChatTaskList('update_steps', {
      steps: [
        { title: 'Inspect codebase', status: 'done' },
        { title: 'Edit files', status: 'in_progress' },
        { title: 'Verify build', status: 'pending' },
        { title: 'Optional check', status: 'skipped' }
      ]
    })

    expect(list).toEqual({
      tasks: [
        { content: 'Inspect codebase', status: 'completed' },
        { content: 'Edit files', status: 'in_progress' },
        { content: 'Verify build', status: 'pending' },
        { content: 'Optional check', status: 'completed' }
      ]
    })
  })

  it('normalizes Gemini/Grok todo_write and write_todos payloads', () => {
    const grokList = normalizeNativeChatTaskList('todo_write', {
      todos: [
        { content: 'Run tests', status: 'inProgress' },
        { content: 'Ship fix', status: 'pending' }
      ]
    })
    expect(grokList).toEqual({
      tasks: [
        { content: 'Run tests', status: 'in_progress' },
        { content: 'Ship fix', status: 'pending' }
      ]
    })

    const geminiList = normalizeNativeChatTaskList('write_todos', {
      todos: [{ description: 'Check logs', status: 'completed' }]
    })
    expect(geminiList).toEqual({
      tasks: [{ content: 'Check logs', status: 'completed' }]
    })
  })
})
