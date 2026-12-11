export type PptxThemeColors = Record<string, string>

const DEFAULT_THEME_COLORS: PptxThemeColors = {
  dk1: '#000000',
  lt1: '#ffffff',
  dk2: '#1f2937',
  lt2: '#f3f4f6',
  accent1: '#2563eb',
  accent2: '#ea580c',
  accent3: '#64748b',
  accent4: '#eab308',
  accent5: '#0284c7',
  accent6: '#16a34a',
  hlink: '#2563eb',
  folHlink: '#7c3aed',
  tx1: '#000000',
  tx2: '#1f2937',
  bg1: '#ffffff',
  bg2: '#f3f4f6'
}

const PRESET_COLOR_MAP: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ef4444',
  green: '#22c55e',
  blue: '#3b82f6',
  yellow: '#eab308',
  gray: '#6b7280',
  grey: '#6b7280',
  silver: '#cbd5e1',
  navy: '#1e3a8a',
  teal: '#0d9488',
  orange: '#f97316',
  purple: '#9333ea'
}

function localNameOf(el: Element): string {
  const name = el.localName || el.tagName
  const colon = name.indexOf(':')
  return (colon !== -1 ? name.slice(colon + 1) : name).toLowerCase()
}

function directChildrenByLocalName(parent: Element | Document, localName: string): Element[] {
  const target = localName.toLowerCase()
  const result: Element[] = []
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i]
    if (node.nodeType === 1 && localNameOf(node as Element) === target) {
      result.push(node as Element)
    }
  }
  return result
}

function firstChildByLocalName(parent: Element | Document, localName: string): Element | null {
  const target = localName.toLowerCase()
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i]
    if (node.nodeType === 1 && localNameOf(node as Element) === target) {
      return node as Element
    }
  }
  return null
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function applyLuminance(hex: string, lumMod?: number, lumOff?: number): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) {
    return hex
  }
  let r = Number.parseInt(clean.slice(0, 2), 16)
  let g = Number.parseInt(clean.slice(2, 4), 16)
  let b = Number.parseInt(clean.slice(4, 6), 16)
  const mod = lumMod !== undefined ? lumMod / 100_000 : 1
  const off = lumOff !== undefined ? (lumOff / 100_000) * 255 : 0
  r = clampByte(r * mod + off)
  g = clampByte(g * mod + off)
  b = clampByte(b * mod + off)
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
}

function applyAlpha(hex: string, alpha?: number): string {
  if (alpha === undefined || alpha >= 100_000) {
    return hex
  }
  const clean = hex.replace('#', '')
  if (clean.length !== 6) {
    return hex
  }
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  const a = Math.max(0, Math.min(1, alpha / 100_000))
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`
}

export function parsePptxThemeColors(themeXml: Document | null): PptxThemeColors {
  const colors: PptxThemeColors = { ...DEFAULT_THEME_COLORS }
  if (!themeXml) {
    return colors
  }
  const findClrScheme = (node: Node): Element | null => {
    for (let i = 0; i < node.childNodes.length; i += 1) {
      const child = node.childNodes[i]
      if (child.nodeType === 1) {
        const el = child as Element
        if (localNameOf(el) === 'clrscheme') {
          return el
        }
        const nested = findClrScheme(el)
        if (nested) {
          return nested
        }
      }
    }
    return null
  }
  const clrScheme = findClrScheme(themeXml)
  if (!clrScheme) {
    return colors
  }
  for (let i = 0; i < clrScheme.childNodes.length; i += 1) {
    const node = clrScheme.childNodes[i]
    if (node.nodeType !== 1) {
      continue
    }
    const el = node as Element
    const srgb = firstChildByLocalName(el, 'srgbClr')
    const sys = firstChildByLocalName(el, 'sysClr')
    const raw =
      srgb?.getAttribute('val') ?? sys?.getAttribute('lastClr') ?? sys?.getAttribute('val')
    if (raw && /^[0-9a-fA-F]{6}$/.test(raw)) {
      colors[localNameOf(el)] = `#${raw.toLowerCase()}`
    }
  }
  colors.tx1 = colors.dk1
  colors.tx2 = colors.dk2
  colors.bg1 = colors.lt1
  colors.bg2 = colors.lt2
  return colors
}

export function resolvePptxColor(
  container: Element | null,
  theme: PptxThemeColors
): string | undefined {
  if (!container) {
    return undefined
  }
  const srgb = firstChildByLocalName(container, 'srgbClr')
  const scheme = firstChildByLocalName(container, 'schemeClr')
  const prst = firstChildByLocalName(container, 'prstClr')
  const colorNode = srgb ?? scheme ?? prst
  if (!colorNode) {
    return undefined
  }
  let baseHex: string | undefined
  if (srgb) {
    const val = srgb.getAttribute('val')
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
      baseHex = `#${val.toLowerCase()}`
    }
  } else if (scheme) {
    const key = scheme.getAttribute('val') ?? ''
    baseHex = theme[key]
  } else if (prst) {
    const key = (prst.getAttribute('val') ?? '').toLowerCase()
    baseHex = PRESET_COLOR_MAP[key]
  }
  if (!baseHex) {
    return undefined
  }
  const lumModEl = firstChildByLocalName(colorNode, 'lumMod')
  const lumOffEl = firstChildByLocalName(colorNode, 'lumOff')
  const alphaEl = firstChildByLocalName(colorNode, 'alpha')
  const lumMod = lumModEl ? Number(lumModEl.getAttribute('val')) : undefined
  const lumOff = lumOffEl ? Number(lumOffEl.getAttribute('val')) : undefined
  const alpha = alphaEl ? Number(alphaEl.getAttribute('val')) : undefined
  const adjusted =
    Number.isFinite(lumMod) || Number.isFinite(lumOff)
      ? applyLuminance(
          baseHex,
          Number.isFinite(lumMod) ? lumMod : undefined,
          Number.isFinite(lumOff) ? lumOff : undefined
        )
      : baseHex
  return Number.isFinite(alpha) ? applyAlpha(adjusted, alpha) : adjusted
}

export function extractSolidFill(el: Element | null, theme: PptxThemeColors): string | undefined {
  if (!el) {
    return undefined
  }
  if (firstChildByLocalName(el, 'noFill')) {
    return undefined
  }
  const solid = firstChildByLocalName(el, 'solidFill')
  if (solid) {
    return resolvePptxColor(solid, theme)
  }
  const grad = firstChildByLocalName(el, 'gradFill')
  if (grad) {
    const gsLst = firstChildByLocalName(grad, 'gsLst')
    const stops = gsLst ? directChildrenByLocalName(gsLst, 'gs') : []
    const firstStopColor = stops.length > 0 ? resolvePptxColor(stops[0], theme) : undefined
    return firstStopColor
  }
  return undefined
}
