// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkerActivityDetails } from './WorkerActivityRow'

afterEach(cleanup)

describe('WorkerActivityDetails identity filtering', () => {
  it('omits placeholder provider, model and effort values', () => {
    const { container } = render(
      <WorkerActivityDetails
        title="Review journal"
        agent="codex"
        provider="unknown"
        model="--"
        effort="default"
        workspaceId={null}
      />
    )
    expect(container.textContent).toContain('Review journal')
    expect(container.textContent).not.toContain('Provider')
    expect(container.textContent).not.toContain('Model')
    expect(container.textContent).not.toContain('Effort')
    expect(container.textContent).not.toContain('unknown')
    expect(container.textContent).not.toContain('--')
    expect(container.textContent).not.toContain('default')
  })

  it('shows real provider, model and effort values', () => {
    const { container } = render(
      <WorkerActivityDetails
        title="Review journal"
        agent="codex"
        provider="kernex"
        model="deepseek-flash"
        effort="high"
        workspaceId={null}
      />
    )
    expect(container.textContent).toContain('Providerkernex')
    expect(container.textContent).toContain('Modeldeepseek-flash')
    expect(container.textContent).toContain('Efforthigh')
  })
})
