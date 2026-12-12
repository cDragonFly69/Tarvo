#!/usr/bin/env node
/**
 * Old-vs-new benchmark for RUST-03 5.2 (bounded file listing, full-text search, markdown document listing).
 * Usage:
 *   TAVRO_BACKGROUND_LAUNCH=1 ./node_modules/.bin/tsx config/scripts/performance/rust-runtime/workspace-files-search-52-benchmark.mjs <tavro-rust-binary> <output-dir> [rounds]
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { bundledRipgrepCommand } from '../../../../src/main/ripgrep/bundled-ripgrep-path'
import {
  buildRgArgsForQuickOpen,
  normalizeQuickOpenRgLine
} from '../../../../src/shared/quick-open/quick-open-filter'
import { getQuickOpenRgOutputMode } from '../../../../src/shared/quick-open/quick-open-ripgrep-output-mode'
import { quickOpenListingPathFilter } from '../../../../src/shared/quick-open/quick-open-listing-path-filter'
import {
  limitQuickOpenFilesBySerializedBytes,
  serializedQuickOpenPathBytes
} from '../../../../src/shared/quick-open/quick-open-transport-budget'
import {
  buildRgArgs,
  createAccumulator,
  finalize,
  ingestRgJsonLine
} from '../../../../src/shared/file-search/text-search'
import { SearchSubprocessLineAccumulator } from '../../../../src/shared/process-streams/search-subprocess-lines'
import {
  isMarkdownDocumentName,
  markdownDocumentFromRelativePath
} from '../../../../src/shared/file-listing/markdown-document-paths'
import { joinSearchRoot } from '../../../../src/shared/file-search/text-search-paths'
import { runRustWorkspaceListFiles } from '../../../../src/main/ipc/filesystem/search/rust-workspace-list-files'
import {
  MARKDOWN_DOCUMENT_LISTING_ARGS,
  runRustWorkspaceMarkdownListing
} from '../../../../src/main/ipc/filesystem/search/rust-workspace-markdown-listing'
import { runRustWorkspaceTextSearch } from '../../../../src/main/ripgrep/rust-workspace-text-search'

const rgPath = bundledRipgrepCommand({ wsl: false })
if (!process.argv[2] || !process.argv[3]) {
  throw new Error('Expected <tavro-rust-binary> <output-dir> [rounds]')
}
const rustBinary = resolve(process.argv[2])
const outputDir = resolve(process.argv[3])
const rounds = Number(process.argv[4] ?? 8)
if (!Number.isSafeInteger(rounds) || rounds < 1) {
  throw new Error('Expected a positive integer round count')
}
const repoRoot = process.cwd()

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
  return sorted[idx]
}

function sha256(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

async function runLegacyListFiles(rootPath, primary, ignoredPass, maxResults, maxSerializedBytes) {
  const includePath = quickOpenListingPathFilter([])
  const files = new Set()
  let serializedBytes = 2

  const runPass = (args) =>
    new Promise((resolvePass, rejectPass) => {
      const child = spawn(rgPath, args, { cwd: rootPath, stdio: ['ignore', 'pipe', 'ignore'] })
      let buf = ''
      let done = false
      const finish = (err) => {
        if (done) {
          return
        }
        done = true
        if (err) {
          rejectPass(err)
        } else {
          resolvePass()
        }
      }
      const processLine = (rawLine) => {
        const relPath = normalizeQuickOpenRgLine(
          rawLine,
          getQuickOpenRgOutputMode(rawLine, rawLine, rootPath)
        )
        if (relPath === null || !includePath(relPath) || files.has(relPath)) {
          return false
        }
        if (maxResults !== undefined && files.size >= maxResults) {
          return true
        }
        if (maxSerializedBytes !== undefined) {
          const next = serializedQuickOpenPathBytes(relPath) + (files.size === 0 ? 0 : 1)
          if (serializedBytes + next > maxSerializedBytes) {
            return true
          }
          serializedBytes += next
        }
        files.add(relPath)
        return maxResults !== undefined && files.size >= maxResults
      }
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        buf += chunk
        let start = 0
        let idx = buf.indexOf('\0', start)
        while (idx !== -1) {
          if (processLine(buf.substring(start, idx))) {
            buf = ''
            child.kill('SIGKILL')
            finish()
            return
          }
          start = idx + 1
          idx = buf.indexOf('\0', start)
        }
        buf = start < buf.length ? buf.substring(start) : ''
      })
      child.once('error', finish)
      child.once('close', () => {
        if (!done && buf) {
          processLine(buf)
        }
        finish()
      })
    })

  await runPass(primary)
  if (
    (maxResults === undefined || files.size < maxResults) &&
    (maxSerializedBytes === undefined || serializedBytes < maxSerializedBytes)
  ) {
    await runPass(ignoredPass)
  }
  const result = Array.from(files).slice(0, maxResults)
  return maxSerializedBytes === undefined
    ? result
    : limitQuickOpenFilesBySerializedBytes(result, maxSerializedBytes)
}

async function runLegacyTextSearch(rootPath, options, extraArgs = []) {
  const maxResults = Math.max(1, Math.min(options.maxResults ?? 2000, 2000))
  const rgArgs = [...extraArgs, ...buildRgArgs(options.query, '.', options)]
  return new Promise((resolveSearch, rejectSearch) => {
    const child = spawn(rgPath, rgArgs, { cwd: rootPath, stdio: ['ignore', 'pipe', 'ignore'] })
    const acc = createAccumulator()
    const lines = new SearchSubprocessLineAccumulator(undefined, 'discard')
    let done = false
    const finish = () => {
      if (done) {
        return
      }
      done = true
      resolveSearch(finalize(acc))
    }
    const processLine = (line) => {
      ingestRgJsonLine(line, rootPath, acc, maxResults)
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (!lines.push(chunk, processLine)) {
        acc.truncated = true
      }
      if (acc.totalMatches >= maxResults) {
        acc.truncated = true
        child.kill('SIGKILL')
        finish()
      }
    })
    child.once('error', rejectSearch)
    child.once('close', (code, signal) => {
      const tail = !signal && (code === 0 || code === 1) ? lines.finish() : null
      if (tail !== null) {
        processLine(tail)
      }
      finish()
    })
  })
}

async function runLegacyMarkdownList(rootPath) {
  return new Promise((resolveList, rejectList) => {
    const child = spawn(rgPath, MARKDOWN_DOCUMENT_LISTING_ARGS, {
      cwd: rootPath,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const documents = []
    let carry = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      carry += chunk
      let start = 0
      let end
      while ((end = carry.indexOf('\0', start)) !== -1) {
        const path = carry.slice(start, end)
        if (path.startsWith('./') && isMarkdownDocumentName(path)) {
          const doc = markdownDocumentFromRelativePath(rootPath, path.slice(2))
          if (doc) {
            doc.filePath = joinSearchRoot(rootPath, doc.relativePath)
            documents.push(doc)
          }
        }
        start = end + 1
      }
      carry = carry.slice(start)
    })
    child.once('error', rejectList)
    child.once('close', () => {
      resolveList(documents.sort((a, b) => a.relativePath.localeCompare(b.relativePath)))
    })
  })
}

async function runScenario(name, runLegacy, runRust) {
  const legacySamples = []
  const rustSamples = []
  let legacyHash = null
  let rustHash = null
  let hashConsistent = true

  for (let round = 0; round < rounds; round++) {
    const order = round % 2 === 0 ? ['legacy', 'rust'] : ['rust', 'legacy']
    for (const impl of order) {
      const rssBefore = process.memoryUsage().rss
      const t0 = performance.now()
      const output = impl === 'legacy' ? await runLegacy() : await runRust()
      const durationMs = Number((performance.now() - t0).toFixed(3))
      const rssAfter = process.memoryUsage().rss
      const hash = sha256(output)
      if (impl === 'legacy') {
        if (legacyHash === null) {
          legacyHash = hash
        }
        if (hash !== legacyHash) {
          hashConsistent = false
        }
        legacySamples.push({
          round,
          durationMs,
          hash,
          parentRssBefore: rssBefore,
          parentRssAfter: rssAfter
        })
      } else {
        if (rustHash === null) {
          rustHash = hash
        }
        if (hash !== rustHash) {
          hashConsistent = false
        }
        rustSamples.push({
          round,
          durationMs,
          hash,
          parentRssBefore: rssBefore,
          parentRssAfter: rssAfter
        })
      }
    }
  }
  if (legacyHash !== rustHash) {
    hashConsistent = false
  }
  const legacyDurations = legacySamples.map((s) => s.durationMs)
  const rustDurations = rustSamples.map((s) => s.durationMs)
  const legacyMedianMs = Number(median(legacyDurations).toFixed(3))
  const rustMedianMs = Number(median(rustDurations).toFixed(3))
  const deltaPct = Number((((rustMedianMs - legacyMedianMs) / legacyMedianMs) * 100).toFixed(2))
  return {
    name,
    rounds,
    hashConsistent,
    legacyHashPrefix: legacyHash?.slice(0, 12) ?? '',
    rustHashPrefix: rustHash?.slice(0, 12) ?? '',
    legacyMedianMs,
    legacyP95Ms: Number(p95(legacyDurations).toFixed(3)),
    rustMedianMs,
    rustP95Ms: Number(p95(rustDurations).toFixed(3)),
    deltaPct,
    legacySamples,
    rustSamples
  }
}

async function main() {
  await mkdir(outputDir, { recursive: true })
  const built = buildRgArgsForQuickOpen({
    searchRoot: '.',
    excludePathPrefixes: [],
    forceSlashSeparator: false
  })
  // Single-thread rg ensures deterministic traversal order for exact old-vs-new output hash verification.
  const primary = ['--threads', '1', ...built.primary]
  const ignoredPass = ['--threads', '1', ...built.ignoredPass]

  const scenarios = []

  // 1. Bounded file listing on real Tavro repo (5000 files cap, matching mobile/quick-open)
  scenarios.push(
    await runScenario(
      'repo-list-files-5k',
      () => runLegacyListFiles(repoRoot, primary, ignoredPass, 5000, undefined),
      async () => {
        const res = await runRustWorkspaceListFiles({
          authorizedRootPath: repoRoot,
          primaryArgs: primary,
          ignoredPassArgs: ignoredPass,
          includeIgnored: true,
          excludePathPrefixes: [],
          maxResults: 5000,
          executable: rustBinary,
          rgProgram: rgPath
        })
        return res.files
      }
    )
  )

  // 2. Full-text search on real Tavro repo (complete match set across src/**/*.ts for exact hash parity)
  const textOpts = {
    rootPath: repoRoot,
    query: 'resolveAuthorizedPath',
    caseSensitive: true,
    wholeWord: false,
    useRegex: false,
    maxResults: 2000,
    includePattern: 'src/**/*.ts'
  }
  const canonicalizeSearchResult = (res) => ({
    ...res,
    files: [...res.files].sort((a, b) => a.relativePath.localeCompare(b.relativePath))
  })
  scenarios.push(
    await runScenario(
      'repo-text-search-full',
      async () => canonicalizeSearchResult(await runLegacyTextSearch(repoRoot, textOpts, [])),
      async () =>
        canonicalizeSearchResult(
          await runRustWorkspaceTextSearch({
            options: textOpts,
            rootPath: repoRoot,
            resultRootPath: repoRoot,
            onSpawn: () => () => undefined,
            executable: rustBinary,
            rgProgram: rgPath
          })
        )
    )
  )

  // 3. Markdown document listing on real Tavro repo
  scenarios.push(
    await runScenario(
      'repo-list-markdown',
      () => runLegacyMarkdownList(repoRoot),
      () =>
        runRustWorkspaceMarkdownListing({
          rootPath: repoRoot,
          rgArgs: MARKDOWN_DOCUMENT_LISTING_ARGS,
          allowPartialListing: true,
          executable: rustBinary,
          rgProgram: rgPath
        })
    )
  )

  const report = {
    generatedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    nodeVersion: process.version,
    rustSha256: createHash('sha256')
      .update(await readFile(rustBinary))
      .digest('hex'),
    rounds,
    samplesTotal: scenarios.length * rounds * 2,
    allHashesConsistent: scenarios.every((s) => s.hashConsistent),
    rssLimitation:
      'Only Node parent process RSS is recorded; Rust child process peak RSS and full Electron memory are not measured here.',
    scenarios
  }

  const outPath = join(outputDir, 'benchmark.json')
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  console.log(
    JSON.stringify(
      {
        outPath,
        samplesTotal: report.samplesTotal,
        allHashesConsistent: report.allHashesConsistent,
        summary: scenarios.map((s) => ({
          name: s.name,
          legacyMedianMs: s.legacyMedianMs,
          legacyP95Ms: s.legacyP95Ms,
          rustMedianMs: s.rustMedianMs,
          rustP95Ms: s.rustP95Ms,
          deltaPct: s.deltaPct,
          hashConsistent: s.hashConsistent,
          legacyHashPrefix: s.legacyHashPrefix,
          rustHashPrefix: s.rustHashPrefix
        }))
      },
      null,
      2
    )
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
