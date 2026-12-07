import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAcpAgentConnection } from '../../../../src/main/acp/process/acp-agent-connection'
import { resolveAcpLaunchCommand } from '../../../../src/main/acp/launch/acp-launch-command'
import { DSH_LAUNCH_SPEC } from '../../../../src/main/dsh/dsh-acp-launch-spec'
import { dshListingSessionArgs } from '../../../../src/main/dsh/dsh-acp-patches'
import { acpSelectChoices } from '../../../../src/main/acp/options/acp-select-choices'
import { setAppEnvironment } from '../../../../src/shared/app-lifecycle/app-environment'
import { readSessionModels } from '../../../../src/main/acp/discovery/acp-listing-session-models'
import { buildNewTabAgentMenuRows } from '../../../../src/shared/agent-launch/picker/agent-launch-picker-rows'
import { syntheticMessageStream } from './synthetic-message-stream'

async function main() {
  process.env.TAVRO_CHILD_PROCESS_WORKER_DISABLED = '1'
  const root = await mkdtemp(join(tmpdir(), 'tavro-dsh-check-'))
  setAppEnvironment({
    getAppPath: () => process.cwd(),
    getPath: () => root,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: (code) => process.exit(code),
    getAppMetrics: () => []
  })
  const cwd = join(root, 'workspace')
  const home = join(root, 'home')
  const instructions = join(root, 'instructions')
  await Promise.all([cwd, home, instructions].map((path) => mkdir(path, { mode: 0o700 })))
  const requests: Record<string, unknown>[] = []
  let paused = false
  let toolNext = false
  const marker = join(root, 'permission-marker')
  let received: (() => void) | undefined
  const server = createServer(async (request, response) => {
    try {
      assert.equal(request.url, '/v1/messages')
      const chunks = []
      for await (const chunk of request) {
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString())
      requests.push(body)
      received?.()
      if (paused) {
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const tool = toolNext
      toolNext = false
      response.end(syntheticMessageStream(body.model, tool, marker))
    } catch (error) {
      console.error(error)
      response.writeHead(500).end('invalid synthetic request')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const personaPatch = join(root, 'persona.patch.yml')
  await writeFile(
    personaPatch,
    JSON.stringify([
      {
        id: 'system-prompt',
        config: {
          personaPrefix: 'TAVRO_EXISTING_PERSONA_PREFIX',
          personaSuffix: 'TAVRO_EXISTING_PERSONA_SUFFIX'
        }
      }
    ])
  )
  const launch = resolveAcpLaunchCommand(
    DSH_LAUNCH_SPEC,
    { PATH: '/usr/bin:/bin', HOME: home },
    { dataDirectory: null }
  )
  assert.ok(launch.command.endsWith('/dsh'), 'official CLI must resolve')
  const added = await DSH_LAUNCH_SPEC.instructions!.launch({
    text: 'TAVRO_LITERAL_INSTRUCTIONS {{not_a_prompt_variable}}',
    file: async () => {
      throw new Error('Unexpected file delivery')
    },
    emptyFolder: async () => {
      throw new Error('Unexpected empty folder delivery')
    },
    folder: async (path, content) => {
      await writeFile(join(instructions, path), content, { mode: 0o600 })
      return instructions
    },
    cwd,
    env: {},
    version: '0.2.2-rc.5'
  })
  const env = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: home,
    DSH_HOME: join(home, '.dsh'),
    AGENTS_HOME: join(home, '.agents'),
    DSH_TELEMETRY_DISABLED: '1',
    TAVRO_BACKGROUND_LAUNCH: '1',
    DEEPSEEK_API_KEY: 'synthetic-test-key',
    DEEPSEEK_BASE_URL: `http://127.0.0.1:${address.port}`,
    ...DSH_LAUNCH_SPEC.env
  }
  const connections: ReturnType<typeof createAcpAgentConnection>[] = []
  const permissionRequests: unknown[] = []
  const connect = (extraArgs: string[] = []) => {
    const connection = createAcpAgentConnection(
      {
        command: launch.command,
        args: [
          ...launch.prefixArgs,
          ...DSH_LAUNCH_SPEC.args({ fullAccess: false, pluginDirs: [] }),
          '--patch',
          personaPatch,
          ...(added?.args ?? []),
          ...extraArgs
        ],
        cwd,
        env,
        envToDelete: Object.keys(process.env).filter((key) => !(key in env))
      },
      {
        onDiagnostic: (message) => console.error(message),
        onPermission: (request) => {
          permissionRequests.push(request)
          assert.ok(request.options.some((option) => option.optionId === 'reject-once'))
          return { outcome: { outcome: 'selected', optionId: 'reject-once' } }
        }
      }
    )
    connections.push(connection)
    return connection
  }
  const timeout = setTimeout(() => {
    console.error('Live check exceeded 55 seconds')
    void Promise.all(connections.map((connection) => connection.close())).then(() => {
      process.exitCode = 1
    })
  }, 55_000)
  try {
    const connection = connect()
    const initialized = await connection.initialize()
    console.log('initialize', JSON.stringify(initialized))
    const started = await connection.start({ cwd, mcpServers: [] })
    console.log('new', JSON.stringify(started))
    const model = started.response.configOptions?.find(
      (option) => option.category === 'model' && option.type === 'select'
    )
    assert.ok(model?.type === 'select')
    assert.ok(acpSelectChoices(model).length > 0)
    const selected = acpSelectChoices(model).at(-1)!
    const changed = await connection.setConfigOption(model.id, selected.value)
    console.log('model', JSON.stringify(changed))
    const effort = changed.configOptions.find(
      (option) => option.category === 'thought_level' && option.type === 'select'
    )
    if (effort?.type === 'select') {
      const choice = acpSelectChoices(effort).at(-1)!
      console.log(
        'effort',
        JSON.stringify(await connection.setConfigOption(effort.id, choice.value))
      )
    }
    const events: unknown[] = []
    connection.subscribe((event) => events.push(event))
    const reply = await connection.prompt([
      { type: 'text', text: 'Reply with the synthetic acknowledgement.' }
    ])
    assert.equal(reply.stopReason, 'end_turn')
    assert.ok(JSON.stringify(events).includes('TAVRO_DSH_REPLY_OK'))
    const system = JSON.stringify(requests[0].system)
    assert.ok(system.includes('TAVRO_LITERAL_INSTRUCTIONS {{not_a_prompt_variable}}'))
    assert.ok(system.includes('TAVRO_EXISTING_PERSONA_PREFIX'))
    assert.ok(system.includes('TAVRO_EXISTING_PERSONA_SUFFIX'))
    console.log(
      'prompt',
      JSON.stringify({
        delivered: true,
        instructionsPreservedLiterally: true,
        personaPreserved: true
      })
    )
    toolNext = true
    await connection.prompt([{ type: 'text', text: 'Exercise the synthetic permission request.' }])
    assert.equal(permissionRequests.length, 1)
    assert.ok(!(await readdir(root)).includes('permission-marker'))
    console.log(
      'permissions',
      JSON.stringify({
        requests: permissionRequests.length,
        rejected: true,
        commandDidNotRun: true
      })
    )
    paused = true
    const reached = new Promise<void>((resolve) => {
      received = resolve
    })
    const pending = connection.prompt([{ type: 'text', text: 'Pause this synthetic request.' }])
    await reached
    await connection.cancel()
    assert.equal((await pending).stopReason, 'cancelled')
    paused = false
    received = undefined
    await connection.closeSession(started.sessionId)
    assert.equal(await connection.close(), true)
    const resumed = connect()
    const reopened = await resumed.start({
      cwd,
      mcpServers: [],
      sessionId: started.sessionId,
      resumePreference: 'resume'
    })
    assert.equal(reopened.kind, 'resume')
    assert.equal(reopened.sessionId, started.sessionId)
    console.log('resume', JSON.stringify(reopened))
    await resumed.closeSession(started.sessionId)
    assert.equal(await resumed.close(), true)
    const before = await readdir(join(env.DSH_HOME, 'sessions'), { recursive: true })
    const listingFolder = join(root, 'listing')
    await mkdir(listingFolder)
    const listing = connect(await dshListingSessionArgs(listingFolder))
    const discovery = DSH_LAUNCH_SPEC.modelDiscovery
    assert.equal(discovery.kind, 'session')
    if (discovery.kind !== 'session') {
      throw new Error('Expected disposable session discovery')
    }
    const catalog = await readSessionModels(DSH_LAUNCH_SPEC, discovery, listing, listingFolder)
    assert.ok(catalog.models.length >= 2)
    assert.ok(
      catalog.models.some((model) => model.efforts.some((effort) => effort.value === 'max'))
    )
    assert.equal(await listing.close(), true)
    assert.deepEqual(await readdir(join(env.DSH_HOME, 'sessions'), { recursive: true }), before)
    assert.ok((await readdir(join(listingFolder, 'sessions'), { recursive: true })).length > 0)
    const rows = buildNewTabAgentMenuRows({
      settings: { agentDefaultSurface: 'chat' },
      detectedOnHost: [],
      chatAgents: ['dsh'],
      hostChatAnswer: () => 'yes',
      chatProgram: () => 'available'
    })
    assert.ok(rows.some((row) => row.kind === 'chat' && row.agent === 'dsh'))
    assert.ok(!rows.some((row) => row.kind === 'cli' && row.agent === 'dsh'))
    console.log(
      'catalog',
      JSON.stringify({ models: catalog.models, chatWithoutCommunityTui: true })
    )
    console.log(
      JSON.stringify({
        passed: true,
        discoveredDesktopCli: launch.command,
        newSession: true,
        models: true,
        resume: true,
        prompt: true,
        literalInstructions: true,
        preservedPersona: true,
        permissions: true,
        cancel: true,
        isolatedCatalog: true
      })
    )
  } finally {
    clearTimeout(timeout)
    for (const connection of connections) {
      await connection.close()
    }
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    )
    await rm(root, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
