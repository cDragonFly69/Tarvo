// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { isMacCuaDriver } from './CuaDriverPermissionSetup'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'

function makeServer(name: string, detail: string): McpServerView {
  return {
    id: 'srv-1',
    name,
    transport: 'command',
    detail,
    enabled: true,
    status: 'ready'
  } as unknown as McpServerView
}

describe('isMacCuaDriver', () => {
  it('matches bare, unquoted, and quoted cua-driver command paths on macOS', () => {
    expect(isMacCuaDriver(makeServer('custom-cua', 'cua-driver mcp'), 'darwin')).toBe(true)
    expect(
      isMacCuaDriver(
        makeServer('custom-cua', '/Applications/CuaDriver.app/Contents/MacOS/cua-driver mcp'),
        'darwin'
      )
    ).toBe(true)
    expect(
      isMacCuaDriver(
        makeServer('custom-cua', '"/Applications/CuaDriver.app/Contents/MacOS/cua-driver" mcp'),
        'darwin'
      )
    ).toBe(true)
    expect(
      isMacCuaDriver(
        makeServer('custom-cua', "'/Applications/CuaDriver.app/Contents/MacOS/cua-driver'"),
        'darwin'
      )
    ).toBe(true)
    expect(isMacCuaDriver(makeServer('other', '/usr/local/bin/cua-driver-helper'), 'darwin')).toBe(
      false
    )
    expect(isMacCuaDriver(makeServer('cua-driver', 'cua-driver'), 'linux')).toBe(false)
  })
})
