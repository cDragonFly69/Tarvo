import { expect, it } from 'vitest'
import { linkNativeChatFilePaths } from './native-chat-file-link-tree'

it('keeps commands, refs, addresses and globs literal even with a matching host entry', () => {
  const literals = [
    'bun run build',
    'apply_patch',
    'main',
    'origin/main',
    '489daec07',
    '::ffff:1',
    'lib/{a,b}.ts',
    'lib/*.ts'
  ]
  const tree = {
    type: 'root',
    children: [...literals, 'main.ts', 'lib/App.tsx:42', 'Dockerfile'].map((value) => ({
      type: 'inlineCode',
      value
    }))
  }
  linkNativeChatFilePaths(tree, () => true)
  expect(tree.children.slice(0, literals.length)).toEqual(
    literals.map((value) => ({ type: 'inlineCode', value }))
  )
  expect(tree.children.slice(literals.length).map((node) => node.type)).toEqual([
    'link',
    'link',
    'link'
  ])
})
