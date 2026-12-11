import { extractSolidFill, type PptxThemeColors } from './pptx-color'
import type { PptxBox, PptxElement, PptxParagraph, PptxTableCell, PptxTextRun } from './pptx-types'

export type FrameTransform = {
  offsetX: number
  offsetY: number
  scaleX: number
  scaleY: number
}

export function localNameOf(el: Element): string {
  const name = el.localName || el.tagName
  const colon = name.indexOf(':')
  return (colon !== -1 ? name.slice(colon + 1) : name).toLowerCase()
}

export function getAttr(el: Element | null | undefined, name: string): string | null {
  if (!el) {
    return null
  }
  const direct = el.getAttribute(name)
  if (direct !== null) {
    return direct
  }
  const lower = name.toLowerCase()
  return lower !== name ? el.getAttribute(lower) : null
}

export function descendantsByLocalName(
  parent: Document | Element | null | undefined,
  localName: string
): Element[] {
  if (!parent) {
    return []
  }
  const target = localName.toLowerCase()
  const matched: Element[] = []
  const visit = (node: Node): void => {
    for (let i = 0; i < node.childNodes.length; i += 1) {
      const child = node.childNodes[i]
      if (child.nodeType === 1) {
        const el = child as Element
        if (localNameOf(el) === target) {
          matched.push(el)
        }
        visit(el)
      }
    }
  }
  visit(parent)
  return matched
}

export function childByLocalName(
  parent: Element | null | undefined,
  localName: string
): Element | null {
  if (!parent) {
    return null
  }
  const target = localName.toLowerCase()
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i]
    if (node.nodeType === 1 && localNameOf(node as Element) === target) {
      return node as Element
    }
  }
  return null
}

export function childrenByLocalName(
  parent: Element | null | undefined,
  localName: string
): Element[] {
  if (!parent) {
    return []
  }
  const target = localName.toLowerCase()
  const list: Element[] = []
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i]
    if (node.nodeType === 1 && localNameOf(node as Element) === target) {
      list.push(node as Element)
    }
  }
  return list
}

export function readAttrNumber(el: Element | null, name: string): number | null {
  const raw = getAttr(el, name)
  if (raw === null || raw === '') {
    return null
  }
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

export function readBox(
  xfrm: Element | null,
  slideW: number,
  slideH: number,
  frame: FrameTransform
): PptxBox | null {
  if (!xfrm) {
    return null
  }
  const off = childByLocalName(xfrm, 'off')
  const ext = childByLocalName(xfrm, 'ext')
  const rawX = readAttrNumber(off, 'x')
  const rawY = readAttrNumber(off, 'y')
  const rawW = readAttrNumber(ext, 'cx')
  const rawH = readAttrNumber(ext, 'cy')
  if (rawX === null || rawY === null || rawW === null || rawH === null) {
    return null
  }
  const emuX = frame.offsetX + rawX * frame.scaleX
  const emuY = frame.offsetY + rawY * frame.scaleY
  const emuW = rawW * frame.scaleX
  const emuH = rawH * frame.scaleY
  const rot = readAttrNumber(xfrm, 'rot')
  return {
    x: (emuX / slideW) * 100,
    y: (emuY / slideH) * 100,
    w: (emuW / slideW) * 100,
    h: (emuH / slideH) * 100,
    ...(rot ? { rotationDeg: rot / 60_000 } : {})
  }
}

export function parseVerticalAlign(
  anchor: string | null | undefined
): 'top' | 'middle' | 'bottom' | undefined {
  if (anchor === 'ctr') {
    return 'middle'
  }
  if (anchor === 'b') {
    return 'bottom'
  }
  if (anchor === 't') {
    return 'top'
  }
  return undefined
}

export function parseParagraphs(txBody: Element | null, theme: PptxThemeColors): PptxParagraph[] {
  if (!txBody) {
    return []
  }
  const paragraphs: PptxParagraph[] = []
  for (const pEl of childrenByLocalName(txBody, 'p')) {
    const pPr = childByLocalName(pEl, 'pPr')
    const alignRaw = pPr?.getAttribute('algn')
    const align: PptxParagraph['align'] =
      alignRaw === 'ctr'
        ? 'center'
        : alignRaw === 'r'
          ? 'right'
          : alignRaw === 'just'
            ? 'justify'
            : alignRaw === 'l'
              ? 'left'
              : undefined
    const level = readAttrNumber(pPr, 'lvl') ?? undefined
    const buNone = childByLocalName(pPr, 'buNone')
    const buChar = childByLocalName(pPr, 'buChar')?.getAttribute('char')
    const buAuto = childByLocalName(pPr, 'buAutoNum')
    const bullet = buNone ? undefined : (buChar ?? (buAuto ? '•' : undefined))
    const spcBef = readAttrNumber(
      childByLocalName(childByLocalName(pPr, 'spcBef'), 'spcPts'),
      'val'
    )
    const spcAft = readAttrNumber(
      childByLocalName(childByLocalName(pPr, 'spcAft'), 'spcPts'),
      'val'
    )
    const defRPr = childByLocalName(pPr, 'defRPr')
    const runs: PptxTextRun[] = []

    for (let i = 0; i < pEl.childNodes.length; i += 1) {
      const node = pEl.childNodes[i]
      if (node.nodeType !== 1) {
        continue
      }
      const child = node as Element
      const childName = localNameOf(child)
      if (childName === 'br') {
        runs.push({ text: '\n' })
        continue
      }
      if (childName !== 'r' && childName !== 'fld') {
        continue
      }
      const text = childByLocalName(child, 't')?.textContent ?? ''
      if (!text) {
        continue
      }
      const rPr = childByLocalName(child, 'rPr')
      const sz = readAttrNumber(rPr, 'sz') ?? readAttrNumber(defRPr, 'sz')
      const bold = (rPr?.getAttribute('b') ?? defRPr?.getAttribute('b')) === '1'
      const italic = (rPr?.getAttribute('i') ?? defRPr?.getAttribute('i')) === '1'
      const underlineRaw = rPr?.getAttribute('u') ?? defRPr?.getAttribute('u')
      const underline = Boolean(underlineRaw && underlineRaw !== 'none')
      const color = extractSolidFill(rPr, theme) ?? extractSolidFill(defRPr, theme)
      const latin = childByLocalName(rPr, 'latin') ?? childByLocalName(defRPr, 'latin')
      const ea = childByLocalName(rPr, 'ea') ?? childByLocalName(defRPr, 'ea')
      const fontFamily =
        ea?.getAttribute('typeface') ?? latin?.getAttribute('typeface') ?? undefined
      runs.push({
        text,
        ...(sz ? { fontSizePt: sz / 100 } : {}),
        ...(bold ? { bold: true } : {}),
        ...(italic ? { italic: true } : {}),
        ...(underline ? { underline: true } : {}),
        ...(color ? { color } : {}),
        ...(fontFamily && !fontFamily.startsWith('+') ? { fontFamily } : {})
      })
    }
    if (runs.length > 0 || paragraphs.length > 0) {
      paragraphs.push({
        ...(align ? { align } : {}),
        ...(bullet ? { bullet } : {}),
        ...(level !== undefined ? { level } : {}),
        ...(spcBef ? { spaceBeforePt: spcBef / 100 } : {}),
        ...(spcAft ? { spaceAfterPt: spcAft / 100 } : {}),
        runs
      })
    }
  }
  while (
    paragraphs.length > 0 &&
    (paragraphs.at(-1)?.runs.every((run) => !run.text.trim()) ?? false)
  ) {
    paragraphs.pop()
  }
  return paragraphs
}

export function parseTable(
  tblEl: Element,
  box: PptxBox,
  id: string,
  theme: PptxThemeColors
): PptxElement | null {
  const tblGrid = childByLocalName(tblEl, 'tblGrid')
  const gridCols = childrenByLocalName(tblGrid, 'gridCol')
  const colWidths = gridCols.map((col) => readAttrNumber(col, 'w') ?? 1)
  const totalW = colWidths.reduce((sum, w) => sum + w, 0) || 1
  const columnWidthsPct = colWidths.map((w) => (w / totalW) * 100)
  const trNodes = childrenByLocalName(tblEl, 'tr')
  const totalH = trNodes.reduce((sum, tr) => sum + (readAttrNumber(tr, 'h') ?? 0), 0)
  const rows = trNodes.map((tr) => {
    const rowH = readAttrNumber(tr, 'h')
    const cells: PptxTableCell[] = []
    for (const tc of childrenByLocalName(tr, 'tc')) {
      if (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') {
        continue
      }
      const tcPr = childByLocalName(tc, 'tcPr')
      const txBody = childByLocalName(tc, 'txBody')
      const fill = extractSolidFill(tcPr, theme)
      const borderColor =
        extractSolidFill(childByLocalName(tcPr, 'lnB'), theme) ??
        extractSolidFill(childByLocalName(tcPr, 'lnR'), theme)
      const colSpan = readAttrNumber(tc, 'gridSpan') ?? undefined
      const rowSpan = readAttrNumber(tc, 'rowSpan') ?? undefined
      const vAlign = parseVerticalAlign(tcPr?.getAttribute('anchor'))
      cells.push({
        paragraphs: parseParagraphs(txBody, theme),
        ...(fill ? { fill } : {}),
        ...(borderColor ? { borderColor } : {}),
        ...(colSpan && colSpan > 1 ? { colSpan } : {}),
        ...(rowSpan && rowSpan > 1 ? { rowSpan } : {}),
        ...(vAlign ? { verticalAlign: vAlign } : {})
      })
    }
    return {
      ...(rowH && totalH > 0 ? { heightPct: (rowH / totalH) * 100 } : {}),
      cells
    }
  })
  return { kind: 'table', id, box, columnWidthsPct, rows }
}
