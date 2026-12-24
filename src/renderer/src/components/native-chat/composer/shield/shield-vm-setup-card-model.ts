import type {
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'

export type ShieldVmSetupAction = 'download' | 'launch' | 'configure' | 'retry'

/** True when OrbStack or Docker is already on this computer. */
export function vmRuntimeInstalled(runtime: ShieldVmRuntimeStatus | null | undefined): boolean {
  if (!runtime) {
    return false
  }
  return runtime.state !== 'missing' || Boolean(runtime.installedAppName)
}

/**
 * Full isolation was just selected and the app is installed, but the image is
 * still missing or out of date. Missing apps stay manual so we do not start a
 * setup that cannot succeed.
 */
export function shouldAutoStartVmSetup(
  runtime: ShieldVmRuntimeStatus | null | undefined,
  progress: ShieldVmSetupProgress | null | undefined
): boolean {
  if (!runtime || runtime.available || progress?.active) {
    return false
  }
  return vmRuntimeInstalled(runtime)
}

/** A successful launch message is a status line, not a failed setup. */
export function shieldVmLaunchStatusNotice(message: string | null | undefined): string | null {
  const text = message?.trim()
  return text ? text : null
}

export function resolveShieldVmSetupAction(input: {
  runtime: ShieldVmRuntimeStatus | null | undefined
  progress: ShieldVmSetupProgress | null | undefined
  actionNotice: string | null | undefined
}): { action: ShieldVmSetupAction; failureText: string | null; busy: boolean } {
  const { runtime, progress, actionNotice } = input
  const failedFrame = progress && !progress.active && progress.step === 'failed' ? progress : null
  // actionNotice alone is a status (for example "OrbStack 已打开"). Only a failed step is an alert.
  const failureText = failedFrame
    ? failedFrame.error || failedFrame.message || actionNotice || null
    : null
  if (progress?.active) {
    return { action: actionForRuntime(runtime), failureText: null, busy: true }
  }
  if (failureText) {
    return { action: 'retry', failureText, busy: false }
  }
  return { action: actionForRuntime(runtime), failureText: null, busy: false }
}

function actionForRuntime(runtime: ShieldVmRuntimeStatus | null | undefined): ShieldVmSetupAction {
  const state = runtime?.state
  if (state === 'missing' && !runtime?.installedAppName) {
    return 'download'
  }
  if (state === 'stopped') {
    return 'launch'
  }
  // running but not available, image-missing, or any other not-ready state
  return 'configure'
}
