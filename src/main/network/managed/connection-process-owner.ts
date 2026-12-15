import { basename } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { displayProcessName } from './capture-channels'

type Run = (program: string, args: string[]) => Promise<string>

const defaultRun: Run = async (program, args) => {
  const result = await runProcess({
    program,
    args,
    timeoutMs: 3000,
    maxOutputBytes: 4 * 1024 * 1024
  })
  return result.code === 0 ? result.stdout : ''
}

function endpointPort(value: string): number | null {
  const bracketed = /:(\d+)$/.exec(value)
  if (!bracketed) {
    return null
  }
  const port = Number(bracketed[1])
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null
}

export function parseLsofClientOwners(output: string, proxyPort: number): Map<number, number> {
  const owners = new Map<number, number>()
  let pid: number | undefined
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('p')) {
      const parsed = Number(line.slice(1))
      pid = Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
      continue
    }
    if (!pid || !line.startsWith('n')) {
      continue
    }
    const arrow = line.indexOf('->')
    if (arrow === -1) {
      continue
    }
    const local = line.slice(1, arrow)
    const remote = line.slice(arrow + 2)
    if (endpointPort(remote) !== proxyPort) {
      continue
    }
    const localPort = endpointPort(local)
    if (localPort !== null) {
      owners.set(localPort, pid)
    }
  }
  return owners
}

export function parseNetstatClientOwners(output: string, proxyPort: number): Map<number, number> {
  const owners = new Map<number, number>()
  for (const line of output.split(/\r?\n/)) {
    const columns = line.trim().split(/\s+/)
    if (columns[0]?.toUpperCase() !== 'TCP' || columns.length < 5) {
      continue
    }
    const localPort = endpointPort(columns[1] ?? '')
    const remotePort = endpointPort(columns[2] ?? '')
    const pid = Number(columns.at(-1))
    if (localPort !== null && remotePort === proxyPort && Number.isInteger(pid) && pid > 0) {
      owners.set(localPort, pid)
    }
  }
  return owners
}

function executableFromCommandLine(commandLine: string): string | undefined {
  const [first = '', second = ''] = commandLine.trim().split(/\s+/)
  const basenameOf = (value: string): string => basename(value.replace(/^["']|["']$/g, ''))
  const program = basenameOf(first).replace(/\.exe$/i, '')
  if (/^(?:node|bun|deno|python3?)(?:\.exe)?$/i.test(program) && second) {
    return basenameOf(second).replace(/\.(?:c|m)?js$/i, '')
  }
  return program
}

export function parseProcessNames(output: string): Map<number, string> {
  const names = new Map<number, string>()
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line)
    if (!match) {
      continue
    }
    const executable = executableFromCommandLine(match[2]!)
    if (executable) {
      names.set(Number(match[1]), executable)
    }
  }
  return names
}

export function parseTaskListNames(output: string): Map<number, string> {
  const names = new Map<number, string>()
  for (const line of output.split(/\r?\n/)) {
    const match = /^"([^"]+)","(\d+)"/.exec(line.trim())
    if (match) {
      names.set(Number(match[2]), match[1]!.replace(/\.exe$/i, ''))
    }
  }
  return names
}

async function psNames(pids: number[], run: Run): Promise<Map<number, string>> {
  if (pids.length === 0) {
    return new Map()
  }
  if (process.platform === 'win32') {
    return parseTaskListNames(await run('tasklist', ['/FO', 'CSV', '/NH']))
  }
  return parseProcessNames(
    await run('ps', ['-p', pids.join(','), '-o', 'pid=,args=']).catch(() =>
      run('ps', ['-A', '-o', 'pid=,args=']).catch(() => '')
    )
  )
}

/** Maps the proxy's client-side ports to the executable names that opened them. */
export async function resolveProcessOwners(
  proxyPort: number,
  clientPorts: readonly number[],
  run: Run = defaultRun
): Promise<Map<number, string>> {
  const result = new Map<number, string>()
  if (clientPorts.length === 0) {
    return result
  }
  try {
    let owners: Map<number, number>
    if (process.platform === 'win32') {
      owners = parseNetstatClientOwners(await run('netstat', ['-ano']), proxyPort)
    } else {
      const output = await run('lsof', ['-nP', `-iTCP@127.0.0.1:${proxyPort}`, '-F', 'pfPnT'])
      owners = parseLsofClientOwners(output, proxyPort)
    }
    const wanted = new Set(clientPorts)
    const pids = new Set<number>()
    for (const [port, pid] of owners) {
      if (wanted.has(port)) {
        pids.add(pid)
      }
    }
    if (pids.size === 0) {
      return result
    }
    const names = await psNames([...pids], run)
    for (const [port, pid] of owners) {
      const name = displayProcessName(names.get(pid))
      if (wanted.has(port) && name) {
        result.set(port, name)
      }
    }
  } catch {
    // Process attribution is best effort; the connection itself stays recorded.
  }
  return result
}

/** Single-flight and cooldown per proxy port; concurrent connections never stack OS lookups. */
export class ProcessOwnerLookup {
  private readonly inFlight = new Map<number, Promise<Map<number, string>>>()
  private readonly cooldownUntil = new Map<number, number>()

  constructor(
    private readonly run: Run = defaultRun,
    private readonly now: () => number = Date.now,
    private readonly cooldownMs = 1500
  ) {}

  lookup(proxyPort: number, clientPorts: readonly number[]): Promise<Map<number, string>> {
    if (clientPorts.length === 0) {
      return Promise.resolve(new Map())
    }
    const inFlight = this.inFlight.get(proxyPort)
    if (inFlight) {
      return inFlight
    }
    if ((this.cooldownUntil.get(proxyPort) ?? 0) > this.now()) {
      return Promise.resolve(new Map())
    }
    const promise = resolveProcessOwners(proxyPort, clientPorts, this.run)
      .catch(() => new Map<number, string>())
      .finally(() => {
        this.inFlight.delete(proxyPort)
        this.cooldownUntil.set(proxyPort, this.now() + this.cooldownMs)
      })
    this.inFlight.set(proxyPort, promise)
    return promise
  }
}
