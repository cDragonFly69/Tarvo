// OpenIDEA (Apache-2.0), modified for Tavro. See src/renderer/src/vendor/openidea/NOTICE.
type Cell = string | null
/** Column index → the values still shown (IDEA's local filter: checked values). */
export type LocalFilter = ReadonlyMap<number, ReadonlySet<Cell>>

export interface LocalSort {
  column: number
  descending: boolean
}

const NUMBER = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i

function decimalKey(value: string) {
  const parts = NUMBER.exec(value)!
  const fraction = parts[3] ?? ''
  const digits = (parts[2]! + fraction).replace(/^0+/, '')
  if (!digits) return null
  let end = digits.length
  while (digits[end - 1] === '0') end--
  return {
    negative: parts[1] === '-',
    digits: digits.slice(0, end),
    order: BigInt(parts[4] ?? '0') + BigInt(digits.length) - BigInt(fraction.length)
  }
}

function compareNumbers(a: string, b: string): number {
  const difference = Number(a) - Number(b)
  // Distinct floating-point values keep decimal order; rounded ties need the original digits.
  if (difference) return difference
  const left = decimalKey(a)
  const right = decimalKey(b)
  if (!left) return !right ? 0 : right.negative ? 1 : -1
  if (!right) return left.negative ? -1 : 1
  if (left.negative !== right.negative) return left.negative ? -1 : 1
  const direction = left.negative ? -1 : 1
  // Compare decimal orders without expanding even enormous exponents into zeroes.
  if (left.order !== right.order) return direction * (left.order < right.order ? -1 : 1)
  if (left.digits === right.digits) return 0
  return direction * (left.digits < right.digits ? -1 : 1)
}

/** Numbers by value, then text; NULL first (as most databases sort ascending). */
export function compareCells(a: Cell, b: Cell): number {
  if (a === b) return 0
  if (a === null) return -1
  if (b === null) return 1
  if (NUMBER.test(a) && NUMBER.test(b)) return compareNumbers(a, b)
  return a < b ? -1 : 1
}

/**
 * The loaded rows to show, in order: those passing every column filter,
 * sorted by `sort` (stable, original order otherwise). Rows past `fixed`
 * (the table editor's added rows) always stay, last.
 */
export function visibleRows(
  rowCount: number,
  value: (row: number, col: number) => Cell,
  filter: LocalFilter,
  sort: LocalSort | null,
  fixed = rowCount
): number[] {
  let rows: number[] = []
  for (let r = 0; r < Math.min(rowCount, fixed); r++) {
    let shown = true
    for (const [col, allowed] of filter) {
      if (!allowed.has(value(r, col))) {
        shown = false
        break
      }
    }
    if (shown) rows.push(r)
  }
  if (sort) {
    const dir = sort.descending ? -1 : 1
    // compareCells with each row's value, number test and parse done once, not per comparison.
    const v = rows.map((r) => value(r, sort.column))
    const numeric = v.map((x) => x !== null && NUMBER.test(x))
    const n = v.map((x, i) => (numeric[i] ? Number(x) : 0))
    const compare = (i: number, j: number) => {
      const a = v[i]!
      const b = v[j]!
      if (a === b) return 0
      if (a === null) return -1
      if (b === null) return 1
      if (numeric[i] && numeric[j]) return n[i]! - n[j]! || compareNumbers(a, b)
      return a < b ? -1 : 1
    }
    const order = rows.map((_, i) => i).sort((i, j) => dir * compare(i, j) || rows[i]! - rows[j]!)
    rows = order.map((i) => rows[i]!)
  }
  for (let r = fixed; r < rowCount; r++) rows.push(r)
  return rows
}
const NUMERIC_TYPE = /int|num|dec|real|float|double|money|serial|^bit$|^fixed\b/i

/** Numbers are right-aligned (IDEA): by type, else when every sampled value is one. */
export function isNumericColumn(type: string, sample: readonly Cell[]): boolean {
  // ENUM contains "num", but even digit-only labels are strings.
  if (/^enum(?:8|16)?\b/i.test(type)) return false
  if (type && !/^(null|unknown)?$/i.test(type))
    return NUMERIC_TYPE.test(type) && !/point|interval/i.test(type)
  const values = sample.filter((v): v is string => v !== null)
  return values.length > 0 && values.every((v) => NUMBER.test(v))
}

export function toTsv(
  header: readonly string[] | null,
  rows: ReadonlyArray<readonly Cell[]>
): string {
  const clean = (v: Cell) => {
    const text = (v ?? '').replace(/[\t\r\n]+/g, ' ')
    // Paste treats a quote at the start of a field as the opening delimiter.
    return text.startsWith('"') ? `"${text.replace(/"/g, '""')}"` : text
  }
  // A final empty record would look like a trailing newline to the paste reader.
  const lines = rows.map((r, i) =>
    i === rows.length - 1 && r.length === 1 && !r[0] ? '""' : r.map(clean).join('\t')
  )
  if (header) lines.unshift(header.map(clean).join('\t'))
  return lines.join('\n')
}
export function toCsv(
  header: readonly string[] | null,
  rows: ReadonlyArray<readonly Cell[]>
): string {
  const field = (v: Cell) => {
    const s = v ?? ''
    return /[",\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const record = (row: readonly Cell[]) =>
    row.length === 1 && !row[0] ? '""' : row.map(field).join(',')
  const lines = rows.map(record)
  if (header) lines.unshift(record(header))
  return lines.join('\r\n')
}
