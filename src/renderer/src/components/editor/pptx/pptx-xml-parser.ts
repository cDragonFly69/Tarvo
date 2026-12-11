import { strFromU8, unzipSync } from 'fflate'
import { extractSolidFill, parsePptxThemeColors } from './pptx-color'
import type { PptxDeck, PptxElement, PptxSlide } from './pptx-types'
import {
  childByLocalName,
  descendantsByLocalName,
  getAttr,
  localNameOf,
  parseParagraphs,
  parseTable,
  parseVerticalAlign,
  readAttrNumber,
  readBox,
  type FrameTransform
} from './pptx-xml-elements'

const EMU_PER_PT = 12_700
const DEFAULT_WIDTH_EMU = 12_192_000
const DEFAULT_HEIGHT_EMU = 6_858_000

function parseXml(files: Record<string, Uint8Array>, path: string): Document | null {
  const bytes = files[path]
  if (!bytes) {
    return null
  }
  const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc
}

function resolveZipPath(baseFilePath: string, relativeTarget: string): string {
  const cleanTarget = relativeTarget.replace(/^\/+/, '')
  if (relativeTarget.startsWith('/')) {
    return cleanTarget
  }
  const parts = baseFilePath.split('/').slice(0, -1)
  for (const segment of cleanTarget.split('/')) {
    if (!segment || segment === '.') {
      continue
    }
    if (segment === '..') {
      parts.pop()
    } else {
      parts.push(segment)
    }
  }
  return parts.join('/')
}

function parseRelationships(
  files: Record<string, Uint8Array>,
  partPath: string
): Map<string, { target: string; type: string }> {
  const rels = new Map<string, { target: string; type: string }>()
  const idx = partPath.lastIndexOf('/')
  const relsPath =
    idx === -1
      ? `_rels/${partPath}.rels`
      : `${partPath.slice(0, idx)}/_rels/${partPath.slice(idx + 1)}.rels`
  const doc = parseXml(files, relsPath)
  if (!doc) {
    return rels
  }
  const nodes = descendantsByLocalName(doc, 'Relationship')
  for (let i = 0; i < nodes.length; i += 1) {
    const id = getAttr(nodes[i], 'Id')
    const target = getAttr(nodes[i], 'Target')
    const type = getAttr(nodes[i], 'Type') ?? ''
    if (id && target) {
      rels.set(id, { target: resolveZipPath(partPath, target), type })
    }
  }
  return rels
}

function mimeTypeForMedia(path: string): string {
  const lower = path.toLowerCase()
  if (lower.endsWith('.png')) {
    return 'image/png'
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif'
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp'
  }
  if (lower.endsWith('.svg')) {
    return 'image/svg+xml'
  }
  if (lower.endsWith('.bmp')) {
    return 'image/bmp'
  }
  return 'application/octet-stream'
}

/** Parses `.pptx` archive bytes into positioned slide elements and revocable blob URLs. */
export function parsePptxDeck(bytes: Uint8Array): PptxDeck {
  const files = unzipSync(bytes)
  const presentationDoc = parseXml(files, 'ppt/presentation.xml')
  if (!presentationDoc) {
    throw new Error('Invalid PPTX archive: missing ppt/presentation.xml')
  }
  const sldSz = descendantsByLocalName(presentationDoc, 'sldSz')[0] ?? null
  const slideW = readAttrNumber(sldSz, 'cx') ?? DEFAULT_WIDTH_EMU
  const slideH = readAttrNumber(sldSz, 'cy') ?? DEFAULT_HEIGHT_EMU
  const presRels = parseRelationships(files, 'ppt/presentation.xml')
  const themeRel = [...presRels.values()].find((r) => r.type.endsWith('/theme'))
  const theme = parsePptxThemeColors(parseXml(files, themeRel?.target ?? 'ppt/theme/theme1.xml'))

  const mediaUrlCache = new Map<string, string>()
  const objectUrls: string[] = []
  const getMediaUrl = (mediaPath: string): string | null => {
    const cached = mediaUrlCache.get(mediaPath)
    if (cached) {
      return cached
    }
    const raw = files[mediaPath]
    if (!raw) {
      return null
    }
    const blobBytes = new Uint8Array(raw.byteLength)
    blobBytes.set(raw)
    const url = URL.createObjectURL(new Blob([blobBytes], { type: mimeTypeForMedia(mediaPath) }))
    mediaUrlCache.set(mediaPath, url)
    objectUrls.push(url)
    return url
  }

  const readBackground = (
    doc: Document | null,
    rels: Map<string, { target: string; type: string }>
  ): { backgroundColor?: string; backgroundImageSrc?: string } => {
    const cSld = descendantsByLocalName(doc, 'cSld')[0] ?? null
    const bgPr = childByLocalName(childByLocalName(cSld, 'bg'), 'bgPr')
    if (!bgPr) {
      return {}
    }
    const backgroundColor = extractSolidFill(bgPr, theme)
    const blip = childByLocalName(childByLocalName(bgPr, 'blipFill'), 'blip')
    const embedId = getAttr(blip, 'r:embed') ?? blip?.getAttributeNS('*', 'embed') ?? null
    const mediaTarget = embedId ? rels.get(embedId)?.target : undefined
    const backgroundImageSrc = mediaTarget ? (getMediaUrl(mediaTarget) ?? undefined) : undefined
    return {
      ...(backgroundColor ? { backgroundColor } : {}),
      ...(backgroundImageSrc ? { backgroundImageSrc } : {})
    }
  }

  const slidePaths: string[] = []
  const sldIdNodes = descendantsByLocalName(presentationDoc, 'sldId')
  for (let i = 0; i < sldIdNodes.length; i += 1) {
    const rId = getAttr(sldIdNodes[i], 'r:id') ?? sldIdNodes[i].getAttributeNS('*', 'id') ?? ''
    const target = presRels.get(rId)?.target
    if (target) {
      slidePaths.push(target)
    }
  }
  if (slidePaths.length === 0 && files['ppt/presentation.xml']) {
    const rawPres = strFromU8(files['ppt/presentation.xml'])
    for (const match of rawPres.matchAll(/<(?:\w+:)?sldId\b[^>]*\br:id="([^"]+)"/g)) {
      const target = presRels.get(match[1])?.target
      if (target) {
        slidePaths.push(target)
      }
    }
  }

  const parseTree = (
    container: Element,
    rels: Map<string, { target: string; type: string }>,
    frame: FrameTransform,
    out: PptxElement[],
    idPrefix: string
  ): void => {
    for (let i = 0; i < container.childNodes.length; i += 1) {
      const node = container.childNodes[i]
      if (node.nodeType !== 1) {
        continue
      }
      const el = node as Element
      const tag = localNameOf(el)
      const id = `${idPrefix}-${i}`
      if (tag === 'grpsp') {
        const xfrm = childByLocalName(childByLocalName(el, 'grpSpPr'), 'xfrm')
        const gx = readAttrNumber(childByLocalName(xfrm, 'off'), 'x') ?? 0
        const gy = readAttrNumber(childByLocalName(xfrm, 'off'), 'y') ?? 0
        const gw = readAttrNumber(childByLocalName(xfrm, 'ext'), 'cx') ?? 1
        const gh = readAttrNumber(childByLocalName(xfrm, 'ext'), 'cy') ?? 1
        const cx = readAttrNumber(childByLocalName(xfrm, 'chOff'), 'x') ?? 0
        const cy = readAttrNumber(childByLocalName(xfrm, 'chOff'), 'y') ?? 0
        const cw = readAttrNumber(childByLocalName(xfrm, 'chExt'), 'cx') ?? gw
        const ch = readAttrNumber(childByLocalName(xfrm, 'chExt'), 'cy') ?? gh
        const nextScaleX = frame.scaleX * (cw ? gw / cw : 1)
        const nextScaleY = frame.scaleY * (ch ? gh / ch : 1)
        parseTree(
          el,
          rels,
          {
            offsetX: frame.offsetX + gx * frame.scaleX - cx * nextScaleX,
            offsetY: frame.offsetY + gy * frame.scaleY - cy * nextScaleY,
            scaleX: nextScaleX,
            scaleY: nextScaleY
          },
          out,
          id
        )
        continue
      }
      if (tag === 'pic') {
        const box = readBox(
          childByLocalName(childByLocalName(el, 'spPr'), 'xfrm'),
          slideW,
          slideH,
          frame
        )
        const blip = childByLocalName(childByLocalName(el, 'blipFill'), 'blip')
        const embedId = getAttr(blip, 'r:embed') ?? blip?.getAttributeNS('*', 'embed') ?? null
        const mediaTarget = embedId ? rels.get(embedId)?.target : undefined
        const src = mediaTarget ? getMediaUrl(mediaTarget) : null
        if (box && src) {
          out.push({ kind: 'image', id, box, src })
        }
        continue
      }
      if (tag === 'graphicframe') {
        const box = readBox(childByLocalName(el, 'xfrm'), slideW, slideH, frame)
        const tbl = descendantsByLocalName(el, 'tbl')[0] ?? null
        if (box && tbl) {
          const tableEl = parseTable(tbl, box, id, theme)
          if (tableEl) {
            out.push(tableEl)
          }
        }
        continue
      }
      if (tag === 'sp' || tag === 'cxnsp') {
        const spPr = childByLocalName(el, 'spPr')
        const box = readBox(childByLocalName(spPr, 'xfrm'), slideW, slideH, frame)
        if (!box) {
          continue
        }
        const prstGeom = childByLocalName(spPr, 'prstGeom')?.getAttribute('prst') ?? undefined
        const fill = extractSolidFill(spPr, theme)
        const ln = childByLocalName(spPr, 'ln')
        const borderColor = extractSolidFill(ln, theme)
        const lnW = readAttrNumber(ln, 'w')
        const borderWidthPt = lnW ? lnW / EMU_PER_PT : borderColor ? 1 : undefined
        const txBody = childByLocalName(el, 'txBody')
        const verticalAlign = parseVerticalAlign(
          childByLocalName(txBody, 'bodyPr')?.getAttribute('anchor')
        )
        const paragraphs = parseParagraphs(txBody, theme)
        if (fill || borderColor || paragraphs.length > 0) {
          out.push({
            kind: 'shape',
            id,
            box,
            ...(prstGeom ? { presetGeometry: prstGeom } : {}),
            ...(fill ? { fill } : {}),
            ...(borderColor ? { borderColor } : {}),
            ...(borderWidthPt ? { borderWidthPt } : {}),
            ...(verticalAlign ? { verticalAlign } : {}),
            paragraphs
          })
        }
      }
    }
  }

  const identityFrame: FrameTransform = { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 }
  const slides: PptxSlide[] = []
  for (let index = 0; index < slidePaths.length; index += 1) {
    const slidePath = slidePaths[index]
    const slideDoc = parseXml(files, slidePath)
    if (!slideDoc) {
      continue
    }
    const slideRels = parseRelationships(files, slidePath)
    let bg = readBackground(slideDoc, slideRels)
    if (!bg.backgroundColor && !bg.backgroundImageSrc) {
      const layoutRel = [...slideRels.values()].find((r) => r.type.endsWith('/slideLayout'))
      if (layoutRel) {
        bg = readBackground(
          parseXml(files, layoutRel.target),
          parseRelationships(files, layoutRel.target)
        )
      }
    }
    const spTree = descendantsByLocalName(slideDoc, 'spTree')[0] ?? null
    const elements: PptxElement[] = []
    if (spTree) {
      parseTree(spTree, slideRels, identityFrame, elements, `s${index}`)
    }
    slides.push({ index, ...bg, elements })
  }

  return { widthPt: slideW / EMU_PER_PT, heightPt: slideH / EMU_PER_PT, slides, objectUrls }
}
