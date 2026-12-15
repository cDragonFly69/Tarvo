import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessByStdio } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { expect, test } from 'vitest'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { RustKnowledgeRuntime } from './rust-knowledge-runtime'

type JsonRpcError = { code: number; message: string; data?: unknown }
type JsonRpcResponse = {
  jsonrpc: '2.0'
  id: number | string | null
  result?: unknown
  error?: JsonRpcError
}
type McpToolCallResult = {
  content: { type: string; text?: string }[]
  isError?: boolean
}

class StdioMcpClient {
  private readonly child: ChildProcessByStdio<Writable, Readable, Readable>
  private readonly pending = new Map<
    number,
    { resolve: (value: JsonRpcResponse) => void; reject: (error: Error) => void }
  >()
  private buffer = ''
  private nextId = 0
  private stderr = ''
  private closedError: Error | null = null

  constructor(executable: string, args: string[]) {
    this.child = spawnProcess({
      program: executable,
      args,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child.stdout.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8')
      let newlineIndex = this.buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        const line = this.buffer.slice(0, newlineIndex).trim()
        this.buffer = this.buffer.slice(newlineIndex + 1)
        if (line.length > 0) {
          const parsed = JSON.parse(line) as JsonRpcResponse
          if (typeof parsed.id === 'number') {
            const entry = this.pending.get(parsed.id)
            if (entry) {
              this.pending.delete(parsed.id)
              entry.resolve(parsed)
            }
          }
        }
        newlineIndex = this.buffer.indexOf('\n')
      }
    })
    this.child.stderr.on('data', (chunk: Buffer) => {
      this.stderr += chunk.toString('utf8')
    })
    this.child.once('close', (code, signal) => {
      this.closedError = new Error(
        `MCP process exited (${code ?? signal}): ${this.stderr.trim() || 'no stderr'}`
      )
      for (const entry of this.pending.values()) {
        entry.reject(this.closedError)
      }
      this.pending.clear()
    })
  }

  request(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> {
    if (this.closedError) {
      return Promise.reject(this.closedError)
    }
    const id = ++this.nextId
    const payload =
      params === undefined ? { jsonrpc: '2.0', id, method } : { jsonrpc: '2.0', id, method, params }
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.child.stdin.write(`${JSON.stringify(payload)}\n`, (error) => {
        if (error) {
          this.pending.delete(id)
          reject(error)
        }
      })
    })
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    if (!this.closedError) {
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
    }
  }

  async initialize(clientName: string, clientVersion: string): Promise<Record<string, unknown>> {
    const response = await this.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: clientName, version: clientVersion }
    })
    expect(response.error).toBeUndefined()
    this.notify('notifications/initialized', {})
    return response.result as Record<string, unknown>
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<McpToolCallResult> {
    const response = await this.request('tools/call', { name, arguments: args })
    expect(response.error).toBeUndefined()
    return response.result as McpToolCallResult
  }

  async callToolJson<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const result = await this.callTool(name, args)
    expect(result.isError).not.toBe(true)
    const text = result.content.find((block) => block.type === 'text')?.text
    expect(typeof text).toBe('string')
    return JSON.parse(text!) as T
  }

  async close(): Promise<void> {
    if (!this.closedError) {
      this.child.stdin.end()
    }
    await new Promise<void>((resolve) => {
      if (this.child.exitCode !== null || this.child.signalCode !== null) {
        resolve()
        return
      }
      const timer = setTimeout(() => {
        this.child.kill('SIGKILL')
        resolve()
      }, 3000)
      this.child.once('close', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

async function runProcessToExit(
  executable: string,
  args: string[]
): Promise<{ code: number | null; stderr: string }> {
  return await new Promise((resolve) => {
    const child = spawnProcess({
      program: executable,
      args,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.stdin.end()
    child.once('close', (code) => resolve({ code, stderr }))
  })
}

test('verifies Codex, Claude, and Antigravity MCP handshakes, 5-tool discovery, and pagination cursor rejection via real release binary', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tavro-mcp-clients-')))
  const database = join(root, 'knowledge.sqlite')
  const executable = resolveRustRuntimePath()
  const writer = new RustKnowledgeRuntime({ executable, database })
  try {
    await writer.save({
      id: 'kc_handshake',
      expectedRevision: 0,
      title: 'Handshake Fixture',
      body: 'Verified via real tavro-rust binary'
    })
  } finally {
    await writer.close()
  }

  try {
    for (const [clientName, version] of [
      ['codex_cli_rs', '0.177.4'],
      ['claude-code', '2.1.346'],
      ['antigravity-client', '1.5.30']
    ] as const) {
      const client = new StdioMcpClient(executable, ['mcp', '--database', database])
      try {
        const init = await client.initialize(clientName, version)
        expect((init.serverInfo as { name: string }).name).toBe('tavro-knowledge')

        const listResponse = await client.request('tools/list', {})
        expect(listResponse.error).toBeUndefined()
        const tools = (
          listResponse.result as {
            tools: {
              name: string
              inputSchema: { additionalProperties?: boolean }
              annotations?: { readOnlyHint?: boolean }
            }[]
          }
        ).tools
        expect(tools.map((tool) => tool.name)).toEqual([
          'tavro_knowledge_search',
          'tavro_knowledge_read',
          'tavro_memory_sources',
          'tavro_memory_search',
          'tavro_memory_read'
        ])
        for (const tool of tools) {
          expect(tool.inputSchema.additionalProperties).toBe(false)
          expect(tool.annotations?.readOnlyHint).toBe(true)
        }

        const pagedList = await client.request('tools/list', { cursor: 'page-2' })
        expect(pagedList.error?.code).toBe(-32602)

        const unknownTool = await client.request('tools/call', {
          name: 'tavro_nonexistent_tool',
          arguments: {}
        })
        expect(unknownTool.error?.code).toBe(-32602)
      } finally {
        await client.close()
      }
    }
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('verifies end-to-end knowledge lifecycle, revision history, concurrent read/write snapshot consistency, and bounded pagination rejections', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tavro-mcp-concurrent-')))
  const database = join(root, 'knowledge.sqlite')
  const memoryRoot = join(root, 'memories')
  await mkdir(memoryRoot, { recursive: true })
  await Promise.all([
    writeFile(
      join(memoryRoot, 'claude-memory.md'),
      '# Claude Memory\nshared-token: ALPHA-1\nline three\n'
    ),
    writeFile(join(memoryRoot, 'codex-agents.md'), '# Codex Rules\nshared-token: BETA-2\n'),
    writeFile(join(memoryRoot, 'agy-notes.txt'), 'Antigravity Note\nshared-token: GAMMA-3\n'),
    writeFile(join(memoryRoot, 'unlisted.md'), 'secret-token: DO-NOT-EXPOSE\n')
  ])
  const manifestPath = join(root, 'memory-manifest.json')
  await writeFile(
    manifestPath,
    JSON.stringify({
      version: 1,
      sources: [
        {
          id: 'claude-mem',
          agent: 'claude',
          workspace: 'ws-alpha',
          root: memoryRoot,
          files: ['claude-memory.md']
        },
        {
          id: 'codex-mem',
          agent: 'codex',
          workspace: 'ws-alpha',
          root: memoryRoot,
          files: ['codex-agents.md']
        },
        {
          id: 'agy-mem',
          agent: 'antigravity',
          workspace: 'ws-alpha',
          root: memoryRoot,
          files: ['agy-notes.txt']
        },
        {
          id: 'other-ws',
          agent: 'codex',
          workspace: 'ws-other',
          root: memoryRoot,
          files: ['unlisted.md']
        }
      ]
    })
  )

  const executable = resolveRustRuntimePath()
  const writer = new RustKnowledgeRuntime({ executable, database })
  try {
    const created = await writer.save({
      id: 'kc_lifecycle',
      expectedRevision: 0,
      title: '多客户端生命周期测试',
      body: '第一页🦐正文内容，第二页继续验证。'
    })
    expect(created.revision).toBe(1)

    const mcp = new StdioMcpClient(executable, [
      'mcp',
      '--database',
      database,
      '--memory-manifest',
      manifestPath,
      '--workspace',
      'ws-alpha'
    ])
    try {
      await mcp.initialize('codex_cli_rs', '0.177.4')

      // Search & paginated Unicode read
      const search1 = await mcp.callToolJson<{
        totalCards: number
        cards: { id: string; revision: number }[]
      }>('tavro_knowledge_search', { query: '生命周期' })
      expect(search1.totalCards).toBe(1)
      expect(search1.cards).toHaveLength(1)
      expect(search1.cards[0]).toMatchObject({ id: 'kc_lifecycle', revision: 1 })

      const page1 = await mcp.callToolJson<{
        text: string
        nextOffset: number | null
        referenceOnly: boolean
      }>('tavro_knowledge_read', {
        id: 'kc_lifecycle',
        expectedRevision: 1,
        limit: 6
      })
      expect(page1.referenceOnly).toBe(true)
      expect(page1.nextOffset).toBe(6)
      const page2 = await mcp.callToolJson<{ text: string; nextOffset: number | null }>(
        'tavro_knowledge_read',
        { id: 'kc_lifecycle', expectedRevision: 1, offset: page1.nextOffset! }
      )
      expect(page1.text + page2.text).toBe('第一页🦐正文内容，第二页继续验证。')
      expect(page2.nextOffset).toBeNull()

      // Bounded pagination & invalid input rejections on knowledge tools
      for (const [tool, args] of [
        ['tavro_knowledge_search', { query: 'x', limit: 0 }],
        ['tavro_knowledge_search', { query: 'x', limit: 11 }],
        ['tavro_knowledge_search', { query: 'x', type: 'memory' }],
        ['tavro_knowledge_search', { query: 'x'.repeat(8001) }],
        ['tavro_knowledge_search', { query: 'x', extraField: true }],
        ['tavro_knowledge_read', { id: 'kc_lifecycle', limit: 0 }],
        ['tavro_knowledge_read', { id: 'kc_lifecycle', limit: 8001 }],
        ['tavro_knowledge_read', { id: 'kc_lifecycle', offset: 9999 }],
        ['tavro_knowledge_read', { id: '' }],
        ['tavro_knowledge_read', { id: 'missing_card' }]
      ] as [string, Record<string, unknown>][]) {
        const res = await mcp.callTool(tool, args)
        expect(res.isError, `${tool} ${JSON.stringify(args)} should fail`).toBe(true)
      }

      // Concurrent external write while MCP holds read-only handle
      const updated = await writer.save({
        id: 'kc_lifecycle',
        expectedRevision: 1,
        title: '多客户端生命周期测试 v2',
        body: '并发写入后的新版本正文 v2'
      })
      expect(updated.revision).toBe(2)

      // CAS conflict on writer
      await expect(
        writer.save({
          id: 'kc_lifecycle',
          expectedRevision: 1,
          title: 'stale',
          body: 'stale'
        })
      ).rejects.toMatchObject({ code: -32010 })

      // Revision history via writer
      const details = await writer.read('kc_lifecycle')
      expect(details.history.map((entry) => entry.revision)).toEqual([2, 1])
      const revEntry = details.history.find((entry) => entry.revision === 2)
      expect(revEntry).toBeDefined()
      const revText = await writer.revision('kc_lifecycle', revEntry!.id)
      expect(revText.before).toContain('第一页🦐正文内容')
      expect(revText.after).toContain('并发写入后的新版本正文 v2')

      // MCP detects concurrent write: stale expectedRevision fails, fresh search sees rev 2
      const staleRead = await mcp.callTool('tavro_knowledge_read', {
        id: 'kc_lifecycle',
        expectedRevision: 1
      })
      expect(staleRead.isError).toBe(true)
      expect(staleRead.content[0]?.text?.toLowerCase()).toContain('revision changed')

      const search2 = await mcp.callToolJson<{
        cards: { id: string; revision: number; title: string }[]
      }>('tavro_knowledge_search', { query: 'v2' })
      expect(search2.cards[0]).toMatchObject({
        id: 'kc_lifecycle',
        revision: 2,
        title: '多客户端生命周期测试 v2'
      })

      // Parallel in-flight reads over the same MCP stdio connection
      const concurrentReads = await Promise.all(
        Array.from({ length: 6 }, () =>
          mcp.callToolJson<{ id: string; revision: number; text: string }>('tavro_knowledge_read', {
            id: 'kc_lifecycle',
            expectedRevision: 2
          })
        )
      )
      for (const item of concurrentReads) {
        expect(item).toMatchObject({
          id: 'kc_lifecycle',
          revision: 2,
          text: '并发写入后的新版本正文 v2'
        })
      }

      // Cross-agent memory sources, search, pinned read, and invalidation on external file edit
      const sources = await mcp.callToolJson<{
        sources: { source: string; agent: string }[]
      }>('tavro_memory_sources', {})
      expect(sources.sources.map((s) => `${s.source}:${s.agent}`)).toEqual([
        'claude-mem:claude',
        'codex-mem:codex',
        'agy-mem:antigravity'
      ])
      expect((await mcp.callTool('tavro_memory_sources', { unexpected: 1 })).isError).toBe(true)

      const memSearch = await mcp.callToolJson<{
        totalHits: number
        matches: { source: string; agent: string; path: string; sha256: string }[]
      }>('tavro_memory_search', { query: 'shared-token' })
      expect(memSearch.totalHits).toBe(3)
      const claudeHit = memSearch.matches.find((m) => m.agent === 'claude')!
      const memPage1 = await mcp.callToolJson<{ text: string; nextLine: number | null }>(
        'tavro_memory_read',
        {
          source: 'claude-mem',
          path: 'claude-memory.md',
          startLine: 1,
          limitLines: 2,
          expectedSha256: claudeHit.sha256
        }
      )
      expect(memPage1.text).toBe('# Claude Memory\nshared-token: ALPHA-1')
      expect(memPage1.nextLine).toBe(3)

      // External file edit invalidates pinned SHA-256
      await writeFile(join(memoryRoot, 'claude-memory.md'), '# Updated Claude Memory\nnew line\n')
      const staleMem = await mcp.callTool('tavro_memory_read', {
        source: 'claude-mem',
        path: 'claude-memory.md',
        startLine: 1,
        limitLines: 2,
        expectedSha256: claudeHit.sha256
      })
      expect(staleMem.isError).toBe(true)
      expect(staleMem.content[0]?.text).toContain('SHA-256')

      // Bounded memory pagination & security rejections
      for (const [tool, args] of [
        ['tavro_memory_search', { query: 'shared-token', limit: 0 }],
        ['tavro_memory_search', { query: 'shared-token', limit: 11 }],
        ['tavro_memory_search', { query: 'shared-token', source: 'other-ws' }],
        [
          'tavro_memory_read',
          { source: 'claude-mem', path: 'claude-memory.md', startLine: 0, limitLines: 10 }
        ],
        [
          'tavro_memory_read',
          { source: 'claude-mem', path: 'claude-memory.md', startLine: 99, limitLines: 10 }
        ],
        [
          'tavro_memory_read',
          { source: 'claude-mem', path: 'claude-memory.md', startLine: 1, limitLines: 201 }
        ],
        ['tavro_memory_read', { source: 'claude-mem', path: 'unlisted.md' }],
        ['tavro_memory_read', { source: 'claude-mem', path: '../memory-manifest.json' }],
        ['tavro_memory_read', { source: 'other-ws', path: 'unlisted.md' }]
      ] as [string, Record<string, unknown>][]) {
        const res = await mcp.callTool(tool, args)
        expect(res.isError, `${tool} ${JSON.stringify(args)} should fail`).toBe(true)
      }
    } finally {
      await mcp.close()
    }
  } finally {
    await writer.close()
    await rm(root, { force: true, recursive: true })
  }
})

test('fails explicitly on invalid MCP startup flags, cross-platform manifest path violations, symlink escapes, and missing runtime binary', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tavro-mcp-errors-')))
  const executable = resolveRustRuntimePath()
  const database = join(root, 'knowledge.sqlite')
  const writer = new RustKnowledgeRuntime({ executable, database })
  try {
    await writer.save({
      id: 'kc_err_seed',
      expectedRevision: 0,
      title: 'Seed',
      body: 'Body'
    })
  } finally {
    await writer.close()
  }

  try {
    // Missing binary explicit error (no silent fallback)
    const missing = new RustKnowledgeRuntime({
      executable: join(root, 'does-not-exist-tavro-rust'),
      database
    })
    await expect(missing.search({ query: '' })).rejects.toThrow()
    await missing.close()

    // Relative path rejected synchronously by RustKnowledgeRuntime
    expect(
      () => new RustKnowledgeRuntime({ executable: 'relative/tavro-rust', database })
    ).toThrow()

    // MCP startup flag rejections
    const relDb = await runProcessToExit(executable, ['mcp', '--database', 'relative.sqlite'])
    expect(relDb.code).not.toBe(0)
    expect(relDb.stderr).toContain('absolute')

    const missingDb = await runProcessToExit(executable, [
      'mcp',
      '--database',
      join(root, 'nonexistent.sqlite')
    ])
    expect(missingDb.code).not.toBe(0)

    const unpairedManifest = await runProcessToExit(executable, [
      'mcp',
      '--database',
      database,
      '--memory-manifest',
      join(root, 'manifest.json')
    ])
    expect(unpairedManifest.code).not.toBe(0)

    // Cross-platform manifest path contract rejections
    const memDir = join(root, 'mem')
    await mkdir(memDir, { recursive: true })
    for (const badFile of [
      '../escape.md',
      'sub\\file.md',
      'C:drive.md',
      'NUL.txt',
      'COM1.md',
      'secret.json'
    ]) {
      const badManifest = join(root, `bad-${badFile.replace(/[^a-zA-Z0-9]/g, '_')}.json`)
      await writeFile(
        badManifest,
        JSON.stringify({
          version: 1,
          sources: [
            {
              id: 'bad-src',
              agent: 'codex',
              workspace: 'ws',
              root: memDir,
              files: [badFile]
            }
          ]
        })
      )
      const res = await runProcessToExit(executable, [
        'mcp',
        '--database',
        database,
        '--memory-manifest',
        badManifest,
        '--workspace',
        'ws'
      ])
      expect(res.code, `manifest with ${badFile} should fail`).not.toBe(0)
    }

    // Symlink escape rejected on Unix
    if (process.platform !== 'win32') {
      const outside = join(root, 'outside.md')
      await writeFile(outside, 'outside secret')
      await symlink(outside, join(memDir, 'escape.md'))
      const symManifest = join(root, 'sym-manifest.json')
      await writeFile(
        symManifest,
        JSON.stringify({
          version: 1,
          sources: [
            {
              id: 'sym-src',
              agent: 'claude',
              workspace: 'ws',
              root: memDir,
              files: ['escape.md']
            }
          ]
        })
      )
      const mcp = new StdioMcpClient(executable, [
        'mcp',
        '--database',
        database,
        '--memory-manifest',
        symManifest,
        '--workspace',
        'ws'
      ])
      try {
        await mcp.initialize('claude-code', '2.1.346')
        const res = await mcp.callTool('tavro_memory_read', {
          source: 'sym-src',
          path: 'escape.md'
        })
        expect(res.isError).toBe(true)
      } finally {
        await mcp.close()
      }
    }
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('interoperates with official @modelcontextprotocol/sdk Client over stdio against release tavro-rust', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tavro-mcp-sdk-')))
  const database = join(root, 'knowledge.sqlite')
  const memDir = join(root, 'mem')
  await mkdir(memDir, { recursive: true })
  await writeFile(join(memDir, 'notes.md'), 'SDK line 1\nSDK target line 2\n')
  const manifestPath = join(root, 'manifest.json')
  await writeFile(
    manifestPath,
    JSON.stringify({
      version: 1,
      sources: [
        {
          id: 'sdk-source',
          agent: 'antigravity',
          workspace: 'sdk-ws',
          root: memDir,
          files: ['notes.md']
        }
      ]
    })
  )

  const executable = resolveRustRuntimePath()
  const writer = new RustKnowledgeRuntime({ executable, database })
  try {
    await writer.save({
      id: 'kc_sdk',
      expectedRevision: 0,
      title: 'MCP SDK Interop Card',
      body: 'Official SDK readback body'
    })
  } finally {
    await writer.close()
  }

  const transport = new StdioClientTransport({
    command: executable,
    args: [
      'mcp',
      '--database',
      database,
      '--memory-manifest',
      manifestPath,
      '--workspace',
      'sdk-ws'
    ]
  })
  const client = new Client({ name: 'tavro-mcp-sdk-verifier', version: '1.0.0' })
  try {
    await client.connect(transport)
    const listed = await client.listTools()
    expect(listed.tools.map((t) => t.name)).toEqual([
      'tavro_knowledge_search',
      'tavro_knowledge_read',
      'tavro_memory_sources',
      'tavro_memory_search',
      'tavro_memory_read'
    ])

    const search = await client.callTool({
      name: 'tavro_knowledge_search',
      arguments: { query: 'Interop' }
    })
    expect(search.isError).not.toBe(true)
    const searchText = (search.content as { type: string; text?: string }[])[0]?.text ?? ''
    const searchJson = JSON.parse(searchText) as { cards: { id: string; revision: number }[] }
    expect(searchJson.cards[0]).toMatchObject({ id: 'kc_sdk', revision: 1 })

    const read = await client.callTool({
      name: 'tavro_knowledge_read',
      arguments: { id: 'kc_sdk', expectedRevision: 1 }
    })
    expect(read.isError).not.toBe(true)
    const readText = (read.content as { type: string; text?: string }[])[0]?.text ?? ''
    expect(JSON.parse(readText)).toMatchObject({
      id: 'kc_sdk',
      revision: 1,
      text: 'Official SDK readback body'
    })

    const memSearch = await client.callTool({
      name: 'tavro_memory_search',
      arguments: { query: 'target' }
    })
    expect(memSearch.isError).not.toBe(true)
    const memText = (memSearch.content as { type: string; text?: string }[])[0]?.text ?? ''
    expect(JSON.parse(memText)).toMatchObject({ totalHits: 1 })
  } finally {
    await client.close()
    await rm(root, { force: true, recursive: true })
  }
})
