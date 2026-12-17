import { expect, it } from 'vitest'
import {
  continueNativeChatToolRunClause,
  joinNativeChatToolRunClauses
} from './native-chat-tool-run-sentence'

it('shares the Chinese aspect marker across a list without altering the first clause', () => {
  const format = {
    continuation: (clause: string) => continueNativeChatToolRunClause(clause, 'zh-CN'),
    pair: (a: string, b: string) => [a, b].join('、'),
    list: (leading: readonly string[], last: string) => [...leading, last].join('、')
  }
  expect(joinNativeChatToolRunClauses(['正在运行 3 条命令', '正在读取 10 个文件'], format)).toBe(
    '正在运行 3 条命令、读取 10 个文件'
  )
  expect(joinNativeChatToolRunClauses(['已读取', '已编辑', '已搜索'], format)).toBe(
    '已读取、编辑、搜索'
  )
  expect(continueNativeChatToolRunClause('Reading API', 'en-US')).toBe('reading API')
})
