import type { CSSProperties } from 'react'
import type { PptxElement, PptxParagraph, PptxSlide } from './pptx-types'

function borderRadiusFor(presetGeometry?: string, scale = 1): string | undefined {
  if (!presetGeometry) {
    return undefined
  }
  if (presetGeometry === 'ellipse' || presetGeometry === 'oval') {
    return '9999px'
  }
  if (presetGeometry.includes('roundRect') || presetGeometry.includes('RoundRect')) {
    return `${Math.max(2, Math.round(8 * scale))}px`
  }
  return undefined
}

function renderParagraphs(
  paragraphs: readonly PptxParagraph[],
  scale: number,
  defaultColor?: string
): React.JSX.Element {
  return (
    <div className="flex w-full flex-col">
      {paragraphs.map((paragraph, pIdx) => {
        const alignClass =
          paragraph.align === 'center'
            ? 'text-center'
            : paragraph.align === 'right'
              ? 'text-right'
              : paragraph.align === 'justify'
                ? 'text-justify'
                : 'text-left'
        const marginTop = paragraph.spaceBeforePt
          ? `${paragraph.spaceBeforePt * scale}px`
          : undefined
        const marginBottom = paragraph.spaceAfterPt
          ? `${paragraph.spaceAfterPt * scale}px`
          : undefined
        const paddingLeft = paragraph.level ? `${paragraph.level * 14 * scale}px` : undefined
        return (
          <p
            key={pIdx}
            className={`${alignClass} m-0 leading-[1.3] break-words whitespace-pre-wrap`}
            style={{ marginTop, marginBottom, paddingLeft }}
          >
            {paragraph.bullet ? <span className="mr-1">{paragraph.bullet}</span> : null}
            {paragraph.runs.map((run, rIdx) => {
              const fontSizePx = Math.max(4, (run.fontSizePt ?? 14) * scale)
              return (
                <span
                  key={rIdx}
                  style={{
                    fontSize: `${fontSizePx}px`,
                    fontWeight: run.bold ? 700 : 400,
                    fontStyle: run.italic ? 'italic' : 'normal',
                    textDecoration: run.underline ? 'underline' : undefined,
                    color: run.color ?? defaultColor ?? '#111827',
                    fontFamily: run.fontFamily
                  }}
                >
                  {run.text}
                </span>
              )
            })}
          </p>
        )
      })}
    </div>
  )
}

function renderElement(element: PptxElement, scale: number): React.JSX.Element {
  const baseStyle: CSSProperties = {
    position: 'absolute',
    left: `${element.box.x}%`,
    top: `${element.box.y}%`,
    width: `${element.box.w}%`,
    height: `${element.box.h}%`,
    transform: element.box.rotationDeg ? `rotate(${element.box.rotationDeg}deg)` : undefined,
    boxSizing: 'border-box'
  }

  if (element.kind === 'image') {
    return (
      <img
        key={element.id}
        src={element.src}
        alt={element.alt ?? ''}
        draggable={false}
        style={baseStyle}
        className="object-contain select-none"
      />
    )
  }

  if (element.kind === 'table') {
    return (
      <div key={element.id} style={baseStyle} className="overflow-hidden">
        <table className="h-full w-full table-fixed border-collapse">
          <colgroup>
            {element.columnWidthsPct.map((pct, i) => (
              <col key={i} style={{ width: `${pct}%` }} />
            ))}
          </colgroup>
          <tbody>
            {element.rows.map((row, rIdx) => (
              <tr key={rIdx} style={row.heightPct ? { height: `${row.heightPct}%` } : undefined}>
                {row.cells.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    colSpan={cell.colSpan}
                    rowSpan={cell.rowSpan}
                    style={{
                      backgroundColor: cell.fill,
                      borderColor: cell.borderColor ?? 'rgba(148,163,184,0.45)',
                      borderWidth: `${Math.max(0.5, 0.75 * scale)}px`,
                      borderStyle: 'solid',
                      padding: `${Math.max(1, 4 * scale)}px ${Math.max(2, 6 * scale)}px`,
                      verticalAlign: cell.verticalAlign ?? 'middle'
                    }}
                  >
                    {renderParagraphs(cell.paragraphs, scale)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  const justifyClass =
    element.verticalAlign === 'middle'
      ? 'justify-center'
      : element.verticalAlign === 'bottom'
        ? 'justify-end'
        : 'justify-start'
  const borderWidth = element.borderWidthPt ? Math.max(0.5, element.borderWidthPt * scale) : 0
  return (
    <div
      key={element.id}
      style={{
        ...baseStyle,
        backgroundColor: element.fill,
        border: element.borderColor ? `${borderWidth}px solid ${element.borderColor}` : undefined,
        borderRadius: borderRadiusFor(element.presetGeometry, scale),
        padding:
          element.paragraphs.length > 0
            ? `${Math.max(1, 3 * scale)}px ${Math.max(2, 6 * scale)}px`
            : undefined
      }}
      className={`flex flex-col overflow-hidden ${justifyClass}`}
    >
      {element.paragraphs.length > 0 ? renderParagraphs(element.paragraphs, scale) : null}
    </div>
  )
}

export function PptxSlideCanvas({
  slide,
  widthPt,
  heightPt,
  displayWidthPx,
  interactive = true
}: {
  slide: PptxSlide
  widthPt: number
  heightPt: number
  displayWidthPx: number
  interactive?: boolean
}): React.JSX.Element {
  const safeWidthPt = widthPt > 0 ? widthPt : 960
  const safeHeightPt = heightPt > 0 ? heightPt : 540
  const scale = displayWidthPx / safeWidthPt
  const displayHeightPx = Math.round(safeHeightPt * scale)

  return (
    <div
      style={{
        width: `${displayWidthPx}px`,
        height: `${displayHeightPx}px`,
        backgroundColor: slide.backgroundColor ?? '#ffffff',
        backgroundImage: slide.backgroundImageSrc ? `url(${slide.backgroundImageSrc})` : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center'
      }}
      className={`relative shrink-0 overflow-hidden rounded-sm shadow-md ring-1 ring-border/70 ${
        interactive ? 'select-text' : 'pointer-events-none select-none'
      }`}
    >
      {slide.elements.map((element) => renderElement(element, scale))}
    </div>
  )
}
