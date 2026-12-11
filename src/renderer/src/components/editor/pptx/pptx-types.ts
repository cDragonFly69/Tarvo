export type PptxBox = {
  /** All coordinates are percentages (0-100) relative to slide width/height. */
  x: number
  y: number
  w: number
  h: number
  rotationDeg?: number
}

export type PptxTextRun = {
  text: string
  fontSizePt?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  color?: string
  fontFamily?: string
}

export type PptxParagraph = {
  align?: 'left' | 'center' | 'right' | 'justify'
  bullet?: string
  level?: number
  spaceBeforePt?: number
  spaceAfterPt?: number
  runs: PptxTextRun[]
}

export type PptxShapeElement = {
  kind: 'shape'
  id: string
  box: PptxBox
  presetGeometry?: string
  fill?: string
  borderColor?: string
  borderWidthPt?: number
  verticalAlign?: 'top' | 'middle' | 'bottom'
  paragraphs: PptxParagraph[]
}

export type PptxImageElement = {
  kind: 'image'
  id: string
  box: PptxBox
  src: string
  alt?: string
}

export type PptxTableCell = {
  paragraphs: PptxParagraph[]
  fill?: string
  borderColor?: string
  colSpan?: number
  rowSpan?: number
  verticalAlign?: 'top' | 'middle' | 'bottom'
}

export type PptxTableElement = {
  kind: 'table'
  id: string
  box: PptxBox
  columnWidthsPct: number[]
  rows: {
    heightPct?: number
    cells: PptxTableCell[]
  }[]
}

export type PptxElement = PptxShapeElement | PptxImageElement | PptxTableElement

export type PptxSlide = {
  index: number
  backgroundColor?: string
  backgroundImageSrc?: string
  elements: PptxElement[]
}

export type PptxDeck = {
  /** Slide canvas dimensions in PostScript points (1 pt = 12700 EMU). */
  widthPt: number
  heightPt: number
  slides: PptxSlide[]
  /** Blob URLs created during parsing; caller must revoke on unmount. */
  objectUrls: string[]
}
