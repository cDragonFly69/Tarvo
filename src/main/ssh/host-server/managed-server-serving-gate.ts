import type { HostServerUpdateOnConnect } from './managed-server-update-check'
import type { TavrodManagedServing } from '../../managed-server/lifecycle/tavrod-managed-serving'
import type { HostServerOnConnectResult } from './ssh-host-server-on-connect'
import {
  evaluateManagedResultAfterUpdateViaRust,
  evaluateUnservedManagedResultViaRust
} from '../config/rust-remote-ssh-recovery-bridge'

type ManagedRoute = Extract<HostServerOnConnectResult, { route: 'managed' }>

/** No active version continues to update/redeploy the still-linked server; return a managed result for other non-serving states. */
export function unservedManagedResult(
  environmentId: string,
  serving: TavrodManagedServing
): ManagedRoute | null {
  return evaluateUnservedManagedResultViaRust(environmentId, serving)
}

/** Preserve the not-activated note when update did not restore service. */
export function managedResultAfterUpdate(
  environmentId: string,
  serving: TavrodManagedServing,
  update: HostServerUpdateOnConnect
): ManagedRoute {
  return evaluateManagedResultAfterUpdateViaRust(environmentId, serving, update)
}
