import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAcpAgentConnection } from '../../../../src/main/acp/process/acp-agent-connection'
import { ANTIGRAVITY_ACP_DIALECT } from '../../../../src/main/acp/acp-dialects/antigravity-dialect'
import { AcpTimelineTranslator } from '../../../../src/main/acp/timeline/acp-timeline-translator'
import { setAppEnvironment } from '../../../../src/shared/app-lifecycle/app-environment'

const output = process.argv[2]
const command = process.argv[3]
if (!output || !command) {
  throw new Error('usage: live-smoke <receipt.json> <agy-path>')
}
const cwd = await mkdtemp(join(tmpdir(), 'tavro-gemini-usage-smoke-'))
setAppEnvironment({
  getPath: (name) => (name === 'exe' ? process.execPath : cwd),
  getAppPath: () => process.cwd(),
  getVersion: () => 'usage-probe',
  isPackaged: () => false,
  onWillQuit: () => {},
  exit: (code) => process.exit(code),
  getAppMetrics: () => []
})
const receipt: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  model: 'gemini-4-neon'
}
const connection = createAcpAgentConnection(
  {
    command,
    args: ['acp'],
    cwd,
    env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true', TAVRO_BACKGROUND_LAUNCH: '1' }
  },
  {
    onPermission: () => ({ outcome: { outcome: 'cancelled' } }),
    onRequest: () => {
      throw new Error('tool requests are disabled for the usage probe')
    }
  }
)
const timer = setTimeout(() => {
  void connection.close(new Error('usage probe timed out after 50 seconds'))
}, 50000)
try {
  const initialized = await connection.initialize()
  receipt.agentVersion = initialized.agentInfo?.version
  const started = await connection.start({ cwd, mcpServers: [] })
  await connection.setModel('gemini-4-neon', undefined, 10000)
  const lane = new AcpTimelineTranslator({
    sessionId: started.sessionId,
    dialect: ANTIGRAVITY_ACP_DIALECT,
    currentModel: () => 'gemini-4-neon'
  })
  const turns: Record<string, unknown>[] = []
  for (const id of ['first', 'second']) {
    lane.openPrompt(id, Date.now())
    const response = await connection.prompt([
      { type: 'text', text: 'Reply with exactly OK. Do not use any tools.' }
    ])
    const events = lane.promptResult(id, response, Date.now())
    const savedUsage = events.find((event) => event.type === 'turn.usage')?.usage ?? null
    const normalizedTotal = savedUsage
      ? Object.values(savedUsage.tokens).reduce((sum, count) => sum + (count ?? 0), 0)
      : null
    const reportedUsage = response.usage
      ? Object.fromEntries(Object.entries(response.usage).filter(([key]) => key !== '_meta'))
      : null
    turns.push({
      id,
      stopReason: response.stopReason,
      reportedUsage,
      savedUsage,
      normalizedTotal,
      passed: response.stopReason === 'end_turn' && normalizedTotal === response.usage?.totalTokens
    })
  }
  receipt.turns = turns
  receipt.passed = turns.every((turn) => turn.passed)
  lane.dispose()
  if (!receipt.passed) {
    process.exitCode = 1
  }
} catch (error) {
  receipt.passed = false
  receipt.error = error instanceof Error ? error.message : String(error)
  process.exitCode = 1
} finally {
  clearTimeout(timer)
  receipt.childExited = await connection.close()
  await rm(cwd, { recursive: true, force: true })
  receipt.finishedAt = new Date().toISOString()
  await writeFile(output, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(JSON.stringify(receipt, null, 2))
}
