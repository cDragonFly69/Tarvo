#!/usr/bin/env node
// Controlled Electron utility-process run: transient journal-sized heap, then idle GC, with the
// candidate V8 flags versus Chromium's defaults. Measures phys_footprint and V8 heap totals.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const CANDIDATE_EXEC_ARGV = [
  '--js-flags=--max-old-space-size=512 --max-semi-space-size=8 --expose_gc'
]
const IDLE_GC_DELAY_MS = 10_000

const childSource = `const v8 = require('node:v8')
const parentPort = process.parentPort
const mode = process.env.MODE || 'candidate'
let held = []
for (let i = 0; i < 16; i++) {
  held.push(Array.from({ length: 90_000 }, (_, j) => ({ id: \`\${i}:\${j}\`, text: \`page-\${i}-row-\${j}\`, n: j })))
}
const loaded = v8.getHeapStatistics()
parentPort.postMessage({ type: 'loaded', heap: loaded.heap_size_limit, used: loaded.used_heap_size, total: loaded.total_heap_size })
if (mode === 'candidate') {
  const collect = () => {
    try { globalThis.gc() } catch {}
    const heap = v8.getHeapStatistics()
    parentPort.postMessage({ type: 'gc', used: heap.used_heap_size, total: heap.total_heap_size })
  }
  setTimeout(collect, ${IDLE_GC_DELAY_MS}).unref?.()
}
setTimeout(() => { held = null }, 100)
`

const mainSource = `const { app, utilityProcess } = require('electron')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const mode = process.env.MODE || 'candidate'
const candidateArgv = ${JSON.stringify(CANDIDATE_EXEC_ARGV)}
const units = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }
function readFootprintMb(pid) {
  try {
    const out = execFileSync('footprint', ['-p', String(pid)], { encoding: 'utf8', maxBuffer: 5 * 1024 * 1024 })
    const match = /phys_footprint:\\s+([\\d.]+)\\s*(B|KB|MB|GB)?/.exec(out)
    if (!match) return null
    return Math.round((Number.parseFloat(match[1]) * (units[match[2] || 'B'] || 1)) / 1048576 * 10) / 10
  } catch {
    return null
  }
}
app.whenReady().then(() => {
  const child = utilityProcess.fork(path.join(__dirname, 'child.js'), [], {
    serviceName: 'Tavro chat reader',
    stdio: ['ignore', 'ignore', 'pipe'],
    ...(mode === 'candidate' ? { execArgv: candidateArgv } : {})
  })
  let pid = child.pid
  child.on('spawn', () => { pid = child.pid })
  const result = { mode, samples: [] }
  child.on('message', (message) => {
    if (message.type === 'loaded') {
      result.samples.push({ phase: 'after-load', footprintMb: readFootprintMb(pid), heapLimitMb: Math.round(message.heap / 1048576), usedHeapMb: Math.round(message.used / 1048576), totalHeapMb: Math.round(message.total / 1048576) })
    } else if (message.type === 'gc') {
      result.samples.push({ phase: 'after-idle-gc', footprintMb: readFootprintMb(pid), usedHeapMb: Math.round(message.used / 1048576), totalHeapMb: Math.round(message.total / 1048576) })
    }
  })
  setTimeout(() => {
    result.samples.push({ phase: 'after-14s', footprintMb: readFootprintMb(pid) })
    console.log(JSON.stringify(result))
    child.kill()
    setTimeout(() => app.quit(), 200)
  }, 14_000)
})
`

function parseArgs(argv) {
  let output = null
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--output') {
      output = path.resolve(argv[++index])
    } else {
      throw new Error(`Unknown argument: ${argv[index]}`)
    }
  }
  return { output }
}

function main() {
  const { output } = parseArgs(process.argv.slice(2))
  const electronPath = require('electron')
  if (typeof electronPath !== 'string') {
    throw new Error('electron executable path was not resolved')
  }
  const appDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-utility-heap-'))
  try {
    mkdirSync(appDir, { recursive: true })
    writeFileSync(
      path.join(appDir, 'package.json'),
      '{"name":"tavro-utility-heap","main":"main.js"}\n'
    )
    writeFileSync(path.join(appDir, 'child.js'), childSource)
    writeFileSync(path.join(appDir, 'main.js'), mainSource)
    const results = []
    for (const mode of ['baseline', 'candidate']) {
      const run = spawnSync(electronPath, [appDir, '--headless', '--disable-gpu'], {
        encoding: 'utf8',
        timeout: 40_000,
        env: { ...process.env, MODE: mode, ELECTRON_RUN_AS_NODE: '' }
      })
      const line = run.stdout.trim().split('\n').find(Boolean)
      if (!line) {
        throw new Error(`utility benchmark ${mode} produced no output: ${run.stderr.slice(0, 500)}`)
      }
      results.push(JSON.parse(line))
    }
    const report = {
      benchmark: 'tavro-utility-heap-policy',
      generatedAt: new Date().toISOString(),
      candidateExecArgv: CANDIDATE_EXEC_ARGV,
      idleGcDelayMs: IDLE_GC_DELAY_MS,
      results
    }
    if (output) {
      mkdirSync(path.dirname(output), { recursive: true })
      writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`)
    }
    console.log(JSON.stringify(report, null, 2))
  } finally {
    rmSync(appDir, { recursive: true, force: true })
  }
}

main()
