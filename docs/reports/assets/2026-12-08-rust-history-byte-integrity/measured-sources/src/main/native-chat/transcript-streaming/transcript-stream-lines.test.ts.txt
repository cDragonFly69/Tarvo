import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { splitTranscriptStreamLines } from './transcript-stream-lines'

describe('bounded transcript records', () => {
  async function collect(chunks: (Buffer | string)[], limit: number) {
    const records: string[] = []
    for await (const record of splitTranscriptStreamLines(Readable.from(chunks), limit)) {
      records.push(record.line)
    }
    return records
  }

  it('counts UTF-8 bytes across split codepoints', async () => {
    const bytes = Buffer.from('😀é')
    const chunks = [bytes.subarray(0, 2), bytes.subarray(2, 5), bytes.subarray(5)]
    expect((await collect(chunks, 6))[0]).toBe('😀é')
    await expect(collect(chunks, 5)).rejects.toThrow('record exceeds 5 byte limit')
    expect((await collect(['\ud83d', '\ude00'], 4))[0]).toBe('😀')
  })

  it('counts an oversized record the caller replaces without buffering it', async () => {
    const standIn = (head: string) => (head.startsWith('{"big"') ? '{}' : undefined)
    const read = async (chunks: string[]) => {
      const records: { line: string; byteLength: number; terminated: boolean }[] = []
      for await (const record of splitTranscriptStreamLines(Readable.from(chunks), 8, standIn)) {
        records.push(record)
      }
      return records
    }
    expect(await read(['{"big":"', 'x'.repeat(20), 'y"}\n{"a":1}\n{"big":"zz'])).toEqual([
      { line: '{}', byteLength: 32, terminated: true },
      { line: '{"a":1}', byteLength: 8, terminated: true },
      { line: '{}', byteLength: 10, terminated: false }
    ])
    await expect(read(['{"a":"', 'x'.repeat(20)])).rejects.toThrow('record exceeds 8 byte limit')
  })

  it('checks the decoder tail before emitting it', async () => {
    await expect(collect([Buffer.from([0x61, 0xf0, 0x9f])], 3)).rejects.toThrow(
      'record exceeds 3 byte limit'
    )
  })

  it('preserves physical byte boundaries when invalid UTF-8 expands during decoding', async () => {
    const input = Buffer.from([0x61, 0xff, 0x0d, 0x0a, 0xf0, 0x9f, 0x0a, 0x62, 0xc3])
    for (let width = 1; width <= input.length; width++) {
      const chunks: Buffer[] = []
      for (let start = 0; start < input.length; start += width) {
        chunks.push(input.subarray(start, start + width))
      }
      for (const limit of [8, Infinity]) {
        const records: { line: string; byteLength: number; terminated: boolean }[] = []
        for await (const record of splitTranscriptStreamLines(Readable.from(chunks), limit)) {
          records.push(record)
        }
        expect(records).toEqual([
          { line: 'a\ufffd\r', byteLength: 4, terminated: true },
          { line: '\ufffd', byteLength: 3, terminated: true },
          { line: 'b\ufffd', byteLength: 2, terminated: false }
        ])
      }
    }
  })

  it('counts original bytes when oversized corrupt records are replaced', async () => {
    const input = Buffer.concat([
      Buffer.from('{"big":"'),
      Buffer.alloc(20, 0xff),
      Buffer.from('"}\n')
    ])
    const records: { line: string; byteLength: number; terminated: boolean }[] = []
    for await (const record of splitTranscriptStreamLines(
      Readable.from([input.subarray(0, 11), input.subarray(11)]),
      8,
      (head) => (head.startsWith('{"big"') ? '{}' : undefined)
    )) {
      records.push(record)
    }
    expect(records).toEqual([
      { line: '{}', byteLength: 31, terminated: true },
      { line: '', byteLength: 0, terminated: false }
    ])
  })
})
