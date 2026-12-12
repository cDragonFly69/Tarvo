import { spawnProcess } from '@tavro/process-host'
import type { FileHandle } from 'node:fs/promises'
import { getSystemErrorName } from 'node:util'
import { isBinaryBuffer } from '../../../shared/file-preview/binary-buffer'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { fileTooLargeError } from './local-regular-file-read'

const HEADER_BYTES = 9
const READ_TIMEOUT_MS = 30_000

function decodeRead(frame: Buffer, limit: number): Buffer | null {
  if (frame.length >= HEADER_BYTES) {
    const size = Number(frame.readBigUInt64LE(1))
    const body = frame.subarray(HEADER_BYTES)
    const tag = frame.toString('latin1', 0, 1)
    if (tag === 'T' && size === body.length && !isBinaryBuffer(body)) {
      return body
    }
    if (body.length === 0) {
      if (tag === 'B' && size === 0) {
        return null
      }
      if (tag === 'L' && size > limit) {
        throw fileTooLargeError(size, limit)
      }
      if (tag === 'E' && size > 0 && size <= 0x7fffffff) {
        const code = getSystemErrorName(-size)
        throw Object.assign(new Error(`${code}: read`), { code, errno: -size, syscall: 'read' })
      }
    }
  }
  throw new Error('Invalid workspace-local-read response')
}

/** Pass the open descriptor directly. A process broker cannot inherit the caller's fd. */
export async function readRustLocalText(handle: FileHandle, limit: number): Promise<Buffer | null> {
  const frame = await new Promise<Buffer>((resolve, reject) => {
    const child = spawnProcess({
      program: resolveRustRuntimePath(),
      args: ['workspace-local-read'],
      stdio: [handle.fd, 'pipe', 'inherit']
    })
    const chunks: Buffer[] = []
    let total = 0
    const fail = (error: Error): void => {
      child.kill('SIGKILL')
      reject(error)
    }
    const timer = setTimeout(
      () => fail(new Error('workspace-local-read timed out')),
      READ_TIMEOUT_MS
    )
    child.once('error', reject)
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      if (code !== 0) {
        reject(new Error(`workspace-local-read failed (${signal ?? code})`))
        return
      }
      resolve(Buffer.concat(chunks, total))
    })
    if (!child.stdout) {
      fail(new Error('Missing workspace-local-read stdout'))
      return
    }
    child.stdout.once('error', fail).on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > HEADER_BYTES + limit) {
        fail(new Error('Oversized workspace-local-read response'))
        return
      }
      chunks.push(chunk)
    })
  })
  return decodeRead(frame, limit)
}
