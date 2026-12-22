import { spawnProcess } from '@tavro/process-host'
import { nativeExecutableResolver } from '@tavro/process-host/native-executable-resolution'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { endpointAuthorization, hostBridgeForwarder } from './shield-vm-bridge-proxy'
import { hostEnv } from './shield-vm-runtime-probe'
import { stopShieldVm } from './shield-vm-process'

export type HostBridge = { child: ChildProcessWithoutNullStreams; port: number }

/**
 * Spawns the host-side stdio forwarder (`hostBridgeForwarder`) in its own
 * host node process. The managed credential goes only into that child's
 * private environment, which the forwarder reads and deletes immediately;
 * it never appears in any `docker run` argv, container env, or log. The
 * forwarder's guest port is attached and returned only after `ready`.
 */
export async function startHostBridge(endpoint: string): Promise<HostBridge> {
  const url = new URL(endpoint)
  const authorization = endpointAuthorization(endpoint)
  const selection = await nativeExecutableResolver.resolveAsync('node', hostEnv)
  const child = spawnProcess(
    {
      program: 'node',
      args: ['-e', hostBridgeForwarder],
      env: {
        ...hostEnv,
        TAVRO_SHIELD_BRIDGE_AUTH: authorization,
        TAVRO_SHIELD_BRIDGE_PORT: url.port
      },
      stdio: 'pipe'
    },
    selection
  )
  try {
    const port = await waitForReady(child)
    return { child, port }
  } catch (error) {
    await stopShieldVm(child)
    throw error
  }
}

function waitForReady(child: ChildProcessWithoutNullStreams): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => finish(new Error('本机转发器启动超时')), 15000)
    const onError = (error: Error) => finish(error)
    const onClose = () => finish(new Error('本机转发器已关闭'))
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('latin1')
      const match = /^ready:(\d{1,5})\n/.exec(buffer)
      if (match) {
        finish(undefined, Number(match[1]))
      }
    }
    child.stderr.resume()
    function finish(error?: Error, value?: number) {
      clearTimeout(timer)
      child.off('error', onError)
      child.off('close', onClose)
      child.stdout.off('data', onData)
      if (error) {
        reject(error)
      } else {
        resolve(value!)
      }
    }
    child.once('error', onError)
    child.once('close', onClose)
    child.stdout.on('data', onData)
  })
}
