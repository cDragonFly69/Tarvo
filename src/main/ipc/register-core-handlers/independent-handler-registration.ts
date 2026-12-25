import { registerLinearHandlers } from '../linear/register-handlers'
import { registerJiraHandlers } from '../jira/register-handlers'
import { registerBitbucketHandlers } from '../source-control/bitbucket'
import { registerFeedbackHandlers } from '../feedback/feedback'
import { registerExportHandlers } from '../export'
import { registerDeveloperPermissionHandlers } from '../developer-permissions/developer-permissions'
import { registerTerminalRenderDesyncEvidenceHandler } from '../terminal-views/terminal-render-desync-evidence'
import { registerComputerUsePermissionHandlers } from '../computer-use-permissions'
import { registerSessionInspectorHandlers } from '../usage/session-inspector'

/** Handler families that take no services; they register their own channels on call. */
export function registerIndependentHandlers(): void {
  registerLinearHandlers()
  registerJiraHandlers()
  registerBitbucketHandlers()
  registerFeedbackHandlers()
  registerExportHandlers()
  registerDeveloperPermissionHandlers()
  registerTerminalRenderDesyncEvidenceHandler()
  registerComputerUsePermissionHandlers()
  registerSessionInspectorHandlers()
}
