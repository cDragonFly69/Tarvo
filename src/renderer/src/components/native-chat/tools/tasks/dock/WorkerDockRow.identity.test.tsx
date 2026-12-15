// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetWorkerProviderNamesForTests } from '@/components/worker-identity/worker-provider-name'
import { WorkerDockRow, type WorkerDockRowView } from './WorkerDockRow'

const ROUTE_PROVIDER_ID = `ccs-${'a'.repeat(64)}`

const baseRow: WorkerDockRowView = {
  id: 'home/source/worker/attempt-1',
  dispatchId: 'attempt-1',
  source: 'source',
  kind: 'worker',
  name: 'Verifier',
  title: 'Review journal',
  model: null,
  state: 'running',
  changedAt: null,
  startedAt: null,
  reason: null,
  settlement: null,
  resultId: null,
  stoppable: true,
  ownerActionsAvailable: true
}

function renderRow(row: WorkerDockRowView): HTMLElement {
  const { container } = render(
    <TooltipProvider>
      <WorkerDockRow
        row={row}
        mixed={false}
        visible
        pending={false}
        onOpen={() => {}}
        onAction={() => {}}
      />
    </TooltipProvider>
  )
  return container
}

describe('WorkerDockRow identity label', () => {
  beforeEach(() => {
    resetWorkerProviderNamesForTests()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        ccSwitch: {
          accounts: async () => [],
          list: async () => [{ id: ROUTE_PROVIDER_ID, name: 'xsj-1000' }]
        }
      }
    })
  })
  afterEach(() => {
    cleanup()
    resetWorkerProviderNamesForTests()
    delete (window as { api?: unknown }).api
  })

  it('shows provider, model, effort and elapsed for a running worker', async () => {
    const container = renderRow({
      ...baseRow,
      agent: 'codex',
      routeProviderId: ROUTE_PROVIDER_ID,
      model: 'gpt-6.3-astra',
      effort: 'max',
      startedAt: Date.now() - 4 * 60_000 - 1_000
    })
    await waitFor(() => {
      expect(container.querySelector('[data-worker-identity-text]')?.textContent).toBe(
        'xsj-1000 · gpt-6.3-astra · max · 4m'
      )
    })
    expect(container.querySelector('[data-worker-identity-icon] svg')).not.toBeNull()
    const openButton = screen.getByRole('button', {
      name: /Review journal.*xsj-1000 · gpt-6\.3-astra · max · 4m/
    })
    expect(openButton.getAttribute('title')).toContain('Review journal')
    expect(openButton.getAttribute('title')).toContain('xsj-1000 · gpt-6.3-astra · max · 4m')
    expect(container.querySelector('[data-worker-identity]')?.getAttribute('title')).toContain(
      'Review journal'
    )
  })

  it('shows launch metadata immediately for a freshly started worker', async () => {
    const container = renderRow({
      ...baseRow,
      state: 'starting',
      agent: 'codex',
      routeProviderId: ROUTE_PROVIDER_ID,
      model: 'gpt-6.3-astra',
      effort: 'max',
      startedAt: Date.now()
    })
    await waitFor(() => {
      expect(container.querySelector('[data-worker-identity-text]')?.textContent).toContain(
        'xsj-1000 · gpt-6.3-astra · max'
      )
    })
    expect(container.querySelector('[data-worker-identity-text]')?.textContent).toMatch(/ · \d+s$/)
  })

  it('uses the settled time for a finished worker and omits missing fields', async () => {
    const startedAt = Date.now() - 2 * 3_600_000
    const container = renderRow({
      ...baseRow,
      state: 'idle',
      agent: 'claude',
      model: 'sonnet',
      effort: '--',
      startedAt,
      changedAt: startedAt + 3_600_000
    })
    await waitFor(() => {
      expect(container.querySelector('[data-worker-identity-text]')?.textContent).toBe(
        'Claude · sonnet · 1h'
      )
    })
    expect(container.textContent).not.toContain('--')
    expect(container.textContent).not.toContain('unknown')
  })

  it('never renders a huge elapsed time when a link has no started timestamp', async () => {
    const container = renderRow({
      ...baseRow,
      agent: 'codex',
      routeProviderId: ROUTE_PROVIDER_ID,
      model: 'gpt-6.3-astra',
      effort: 'max',
      startedAt: 0
    })
    await waitFor(() => {
      expect(container.querySelector('[data-worker-identity-text]')?.textContent).toBe(
        'xsj-1000 · gpt-6.3-astra · max'
      )
    })
    expect(container.querySelector('[data-worker-identity-text]')?.textContent).not.toMatch(/\d+h/)
  })

  it('falls back to the agent CLI name when no route resolves', async () => {
    const container = renderRow({
      ...baseRow,
      state: 'failed',
      agent: 'codex',
      routeProviderId: null,
      model: 'unknown',
      effort: 'default',
      startedAt: null,
      changedAt: null
    })
    await waitFor(() => {
      expect(container.querySelector('[data-worker-identity-text]')?.textContent).toBe('Codex')
    })
    expect(container.textContent).not.toContain('unknown')
    expect(container.textContent).not.toContain('default')
  })
})
