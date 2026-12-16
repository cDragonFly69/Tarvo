import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'

type RuntimeShowcase = {
  readonly label: string
  readonly agent: string
  readonly live: boolean
  readonly blocks: NativeChatBlock[]
}

const SHOWCASES: readonly RuntimeShowcase[] = [
  {
    label: '1. OpenAI Codex (codex)',
    agent: 'codex',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'c1',
        name: 'read',
        input: { path: 'src/app.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'c1', output: 'ok' },
      {
        type: 'tool-call',
        callId: 'c2',
        name: 'search',
        input: { query: 'timeline' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'c2', output: '3 hits' },
      {
        type: 'tool-call',
        callId: 'c3',
        name: 'shell',
        input: { command: 'pnpm test' },
        state: 'completed',
        durationMs: 420
      },
      { type: 'tool-result', callId: 'c3', output: 'PASS' }
    ]
  },
  {
    label: '2. Anthropic Claude Code (claude-code)',
    agent: 'claude',
    live: true,
    blocks: [
      {
        type: 'tool-call',
        callId: 'cl1',
        name: 'Agent',
        input: { prompt: 'Audit diff' },
        state: 'running'
      },
      {
        type: 'tool-call',
        callId: 'cl2',
        name: 'Bash',
        input: { command: 'pnpm tc:web' },
        state: 'running'
      }
    ]
  },
  {
    label: '3. Google Antigravity (antigravity)',
    agent: 'antigravity',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'ag1',
        name: 'update_steps',
        input: {
          steps: [
            { title: 'Inspect runtime', status: 'done' },
            { title: 'Verify UI', status: 'done' }
          ]
        },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'ag1', output: 'OK' },
      {
        type: 'tool-call',
        callId: 'ag2',
        name: 'write_file',
        input: {
          Path: '/brain/walkthrough.md',
          ArtifactMetadata: { Summary: 'Verified', UserFacing: true, RequestFeedback: false }
        },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'ag2', output: 'Created' },
      {
        type: 'tool-call',
        callId: 'ag3',
        name: 'browser_navigate',
        input: { url: 'http://localhost:5173' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'ag3', output: 'screenshot.png' }
    ]
  },
  {
    label: '4. Google Gemini CLI (gemini-cli)',
    agent: 'gemini',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'g1',
        name: 'google_web_search',
        input: { query: 'gemini cli acp' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'g1', output: 'results' },
      {
        type: 'tool-call',
        callId: 'g2',
        name: 'run_shell_command',
        input: { command: 'node -v' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'g2', output: 'v24' }
    ]
  },
  {
    label: '5. DeepSeek Harness (deepseek-harness)',
    agent: 'dsh',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'd1',
        name: 'read_file',
        input: { path: 'src/dsh.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'd1', output: 'ok' },
      {
        type: 'tool-call',
        callId: 'd2',
        name: 'execute',
        input: { command: 'pnpm lint' },
        state: 'completed',
        durationMs: 310
      },
      { type: 'tool-result', callId: 'd2', output: '0 errors' }
    ]
  },
  {
    label: '6. OpenCode (opencode)',
    agent: 'opencode',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'o1',
        name: 'task',
        input: { description: 'Check schema' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'o1', output: 'ok' },
      {
        type: 'tool-call',
        callId: 'o2',
        name: 'bash',
        input: { command: 'git status' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'o2', output: 'clean' }
    ]
  },
  {
    label: '7. Hermes Agent (hermes)',
    agent: 'hermes',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'h1',
        name: 'terminal',
        input: { command: 'pytest' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'h1', output: 'ok' },
      { type: 'tool-call', callId: 'h2', name: 'compress', input: {}, state: 'completed' },
      { type: 'tool-result', callId: 'h2', output: 'compressed' }
    ]
  },
  {
    label: '8. Pi Coding Agent (pi)',
    agent: 'pi',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'p1',
        name: 'read',
        input: { path: 'src/main.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'p1', output: 'ok' },
      {
        type: 'tool-call',
        callId: 'p2',
        name: 'edit',
        input: { path: 'src/main.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'p2', output: 'patched' }
    ]
  },
  {
    label: '9. Cursor Agent (cursor)',
    agent: 'cursor',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'cu1',
        name: 'cursor/create_plan',
        input: {},
        state: 'completed'
      },
      { type: 'tool-result', callId: 'cu1', output: 'plan' },
      {
        type: 'tool-call',
        callId: 'cu2',
        name: 'edit_file',
        input: { path: 'src/ui.tsx' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'cu2', output: 'ok' }
    ]
  },
  {
    label: '10. GitHub Copilot (github-copilot)',
    agent: 'copilot',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'cp1',
        name: 'github-mcp:list_prs',
        input: {},
        state: 'completed'
      },
      { type: 'tool-result', callId: 'cp1', output: '[]' },
      {
        type: 'tool-call',
        callId: 'cp2',
        name: 'bash',
        input: { command: 'gh status' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'cp2', output: 'ok' }
    ]
  },
  {
    label: '11. Grok Build (grok-build)',
    agent: 'grok',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'gr1',
        name: 'x_search',
        input: { query: 'tavro' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'gr1', output: 'hits' },
      { type: 'tool-call', callId: 'gr2', name: 'update_goal', input: {}, state: 'completed' },
      { type: 'tool-result', callId: 'gr2', output: 'done' }
    ]
  },
  {
    label: '12. Generic Fallback (omp / custom)',
    agent: 'omp',
    live: false,
    blocks: [
      {
        type: 'tool-call',
        callId: 'ge1',
        name: 'Read',
        input: { file_path: 'README.md' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'ge1', output: 'ok' }
    ]
  }
]

export const allAgentNativeTimelines = defineFixture({
  width: 960,
  render: () => (
    <div className="native-chat-appearance grid grid-cols-2 gap-4 bg-chat-canvas p-5">
      {SHOWCASES.map((item) => (
        <div
          key={item.agent}
          className="min-w-0 rounded-lg border border-border/50 bg-chat-canvas p-3"
        >
          <div className="mb-1.5 text-xs font-medium text-chat-foreground">{item.label}</div>
          <NativeChatAgentContext value={item.agent}>
            <NativeChatToolRun
              blocks={item.blocks}
              followsProse={false}
              activeTurnIsWorking={item.live}
              trailing={item.live}
              expandSignal={true}
              disclosureId={`showcase:${item.agent}`}
            />
          </NativeChatAgentContext>
        </div>
      ))}
    </div>
  )
})
