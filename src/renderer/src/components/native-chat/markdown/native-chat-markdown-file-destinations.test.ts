import { expect, it } from 'vitest'
import { routeNativeChatHref } from '../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { remarkNativeChatFileDestinations } from './native-chat-markdown-file-destinations'

it('preserves file locations through Markdown rewriting without treating web paths as files', () => {
  const children = [
    'file:///repo/a%20b.tsx#L42',
    '/repo/main.css#L7',
    'src/main.css',
    'https://example.org/main.css'
  ].map((url) => ({ type: 'link', url }))
  remarkNativeChatFileDestinations()({ type: 'root', children })
  expect(children.map(({ url }) => routeNativeChatHref(url))).toEqual([
    { kind: 'file', pathText: '/repo/a b.tsx:42', line: null },
    { kind: 'file', pathText: '/repo/main.css', line: 7 },
    { kind: 'file', pathText: 'src/main.css', line: null },
    { kind: 'web', url: 'https://example.org/main.css' }
  ])
})
