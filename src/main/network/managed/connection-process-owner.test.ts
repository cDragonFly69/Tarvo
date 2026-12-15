import { expect, test } from 'vitest'
import {
  parseLsofClientOwners,
  parseNetstatClientOwners,
  parseProcessNames,
  parseTaskListNames,
  ProcessOwnerLookup,
  resolveProcessOwners
} from './connection-process-owner'

test('lsof and netstat owners map proxy client ports to process ids', () => {
  const lsof = [
    'p700',
    'f5',
    'n127.0.0.1:54321->127.0.0.1:43111',
    'TST=ESTABLISHED',
    'p800',
    'f6',
    'n[::1]:54322->[::1]:43111',
    'TST=ESTABLISHED',
    'p900',
    'f7',
    'n127.0.0.1:54323->127.0.0.1:43112',
    ''
  ].join('\n')
  expect([...parseLsofClientOwners(lsof, 43111)]).toEqual([
    [54321, 700],
    [54322, 800]
  ])
  const netstat = [
    '  TCP    127.0.0.1:54321    127.0.0.1:43111    ESTABLISHED    700',
    '  TCP    127.0.0.1:54323    127.0.0.1:43112    ESTABLISHED    900',
    '  UDP    127.0.0.1:54324    127.0.0.1:43111    *:*            901'
  ].join('\n')
  expect([...parseNetstatClientOwners(netstat, 43111)]).toEqual([[54321, 700]])
})

test('process name parsers keep only bounded executable basenames', () => {
  expect([
    ...parseProcessNames(
      ' 700 /Applications/Claude.app/Contents/MacOS/claude --token fixture-secret\n 800 node /opt/dsh/cli.js --flag\n'
    )
  ]).toEqual([
    [700, 'claude'],
    [800, 'cli']
  ])
  expect([...parseTaskListNames('"Codex.exe","800","Console","1","12,345 K"')]).toEqual([
    [800, 'Codex']
  ])
})

test('owner resolution maps proxy client ports to display names', async () => {
  const proxyPort = 43111
  const clientPort = 54321
  const lsof = `p700\nf5\nn127.0.0.1:${clientPort}->127.0.0.1:${proxyPort}\nTST=ESTABLISHED\n`
  const netstat = `  TCP    127.0.0.1:${clientPort}    127.0.0.1:${proxyPort}    ESTABLISHED    700`
  const run = async (program: string): Promise<string> => {
    if (program === 'lsof') {
      return lsof
    }
    if (program === 'netstat') {
      return netstat
    }
    if (program === 'ps') {
      return ' 700 /usr/local/bin/agy --acp\n'
    }
    if (program === 'tasklist') {
      return '"agy.exe","700","Console","1","1 K"\n'
    }
    return ''
  }
  const names = await resolveProcessOwners(proxyPort, [clientPort], run)
  expect(names.get(clientPort)).toBe('agy')
})

test('owner lookup single-flights concurrent batches and cools down repeated OS probes', async () => {
  const proxyPort = 43111
  let lsofCalls = 0
  let releaseGate: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve
  })
  const run = async (program: string): Promise<string> => {
    if (program === 'lsof') {
      lsofCalls += 1
      await gate
      return `p700\nf5\nn127.0.0.1:54321->127.0.0.1:${proxyPort}\nTST=ESTABLISHED\n`
    }
    if (program === 'ps') {
      return ' 700 /usr/local/bin/agy --acp\n'
    }
    return ''
  }
  let now = 1000
  const lookup = new ProcessOwnerLookup(run, () => now, 1500)
  const first = lookup.lookup(proxyPort, [54321])
  const concurrent = lookup.lookup(proxyPort, [54322])
  expect(lsofCalls).toBe(1)
  releaseGate()
  const [firstNames, concurrentNames] = await Promise.all([first, concurrent])
  expect(firstNames.get(54321)).toBe('agy')
  expect(concurrentNames).toBe(firstNames)
  expect(lsofCalls).toBe(1)
  now += 500
  expect((await lookup.lookup(proxyPort, [54323])).size).toBe(0)
  expect(lsofCalls).toBe(1)
  now += 2000
  const later = lookup.lookup(proxyPort, [54324])
  expect(lsofCalls).toBe(2)
  releaseGate = () => {}
  await later
})
