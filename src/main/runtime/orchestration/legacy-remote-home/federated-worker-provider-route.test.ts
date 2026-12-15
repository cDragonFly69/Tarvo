import { expect, it } from 'vitest'
import { FederationAttachStartParams } from '../../../../shared/rpc-contract/orchestration/orchestration-federation-start-params'
import type { TavroRuntimeService } from '../../tavro-runtime'
import {
  assertFederatedWorkerProviderRouteUnsupported,
  prepareFederationAttachmentWorkerStart,
  validateFederatedWorkerStartPlacement
} from '../../rpc/methods/orchestration/worker/start/launch/worker-start-validation'

const ROUTE = {
  providerId: 'account:work',
  accountId: 'work'
}

it('fail-closes provider/account routing on legacy federated worker starts', () => {
  expect(() =>
    validateFederatedWorkerStartPlacement(
      {
        from: 'term_coord',
        agent: 'codex',
        model: 'gpt-5.5',
        ...ROUTE
      },
      false
    )
  ).toThrow(/cannot apply --provider-id or --account-id/)
  expect(() =>
    assertFederatedWorkerProviderRouteUnsupported({ providerId: 'account:work' })
  ).toThrow()
  expect(() =>
    prepareFederationAttachmentWorkerStart({
      params: FederationAttachStartParams.parse({
        dispatchId: 'ctx_remote1',
        taskId: 'task_remote1',
        taskSpec: 'work',
        protocolVersion: 1,
        worktree: 'id:wt_remote',
        agent: 'codex',
        model: 'gpt-5.5',
        ...ROUTE
      }),
      createsWorktree: false,
      runtime: {} as TavroRuntimeService
    })
  ).toThrow(/cannot apply --provider-id or --account-id/)
})

it('parses provider/account fields as part of the federation attach protocol', () => {
  const parsed = FederationAttachStartParams.parse({
    dispatchId: 'ctx_remote1',
    taskId: 'task_remote1',
    taskSpec: 'work',
    protocolVersion: 1,
    worktree: 'id:wt_remote',
    agent: 'codex',
    model: 'gpt-5.5',
    ...ROUTE
  })
  expect(parsed).toMatchObject(ROUTE)
  expect(
    FederationAttachStartParams.safeParse({
      dispatchId: 'ctx_remote1',
      taskId: 'task_remote1',
      taskSpec: 'work',
      protocolVersion: 1,
      worktree: 'id:wt_remote',
      accountId: 'work'
    }).success
  ).toBe(false)
})
