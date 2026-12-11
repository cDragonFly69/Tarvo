// @vitest-environment happy-dom
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parsePptxDeck } from './pptx-xml-parser'

const PRESENTATION_XML = `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`

const PRES_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
</Relationships>`

const THEME_XML = `<?xml version="1.0" encoding="UTF-8"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <a:themeElements>
    <a:clrScheme name="Custom">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:accent1><a:srgbClr val="1D4ED8"/></a:accent1>
    </a:clrScheme>
  </a:themeElements>
</a:theme>`

const SLIDE1_XML = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></p:bgPr></p:bg>
    <p:spTree>
      <p:sp>
        <p:spPr>
          <a:xfrm><a:off x="1219200" y="685800"/><a:ext cx="6096000" cy="1371600"/></a:xfrm>
          <a:prstGeom prst="roundRect"/>
          <a:solidFill><a:schemeClr val="accent1"/></a:solidFill>
        </p:spPr>
        <p:txBody>
          <a:bodyPr anchor="ctr"/>
          <a:p>
            <a:pPr algn="ctr"/>
            <a:r><a:rPr sz="2800" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>Architecture Deck</a:t></a:r>
          </a:p>
        </p:txBody>
      </p:sp>
      <p:pic>
        <p:blipFill><a:blip r:embed="rImg1"/></p:blipFill>
        <p:spPr><a:xfrm><a:off x="6096000" y="3429000"/><a:ext cx="3048000" cy="1714500"/></a:xfrm></p:spPr>
      </p:pic>
      <p:graphicFrame>
        <p:xfrm><a:off x="1219200" y="3429000"/><a:ext cx="4000000" cy="1500000"/></p:xfrm>
        <a:graphic><a:graphicData><a:tbl>
          <a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="2000000"/></a:tblGrid>
          <a:tr h="750000">
            <a:tc><a:txBody><a:p><a:r><a:t>Col A</a:t></a:r></a:p></a:txBody></a:tc>
            <a:tc><a:txBody><a:p><a:r><a:t>Col B</a:t></a:r></a:p></a:txBody></a:tc>
          </a:tr>
        </a:tbl></a:graphicData></a:graphic>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`

const SLIDE1_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
</Relationships>`

describe('parsePptxDeck', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('parses slide geometry, theme colors, shapes, embedded images, and tables from a real pptx zip', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pptx-image-1')
    const archive = zipSync({
      'ppt/presentation.xml': strToU8(PRESENTATION_XML),
      'ppt/_rels/presentation.xml.rels': strToU8(PRES_RELS),
      'ppt/theme/theme1.xml': strToU8(THEME_XML),
      'ppt/slides/slide1.xml': strToU8(SLIDE1_XML),
      'ppt/slides/_rels/slide1.xml.rels': strToU8(SLIDE1_RELS),
      'ppt/media/image1.png': new Uint8Array([137, 80, 78, 71])
    })

    const deck = parsePptxDeck(archive)
    expect(deck.widthPt).toBe(960)
    expect(deck.heightPt).toBe(540)
    expect(deck.slides).toHaveLength(1)
    expect(deck.objectUrls).toEqual(['blob:pptx-image-1'])

    const slide = deck.slides[0]
    expect(slide.backgroundColor).toBe('#0f172a')
    expect(slide.elements).toHaveLength(3)

    expect(slide.elements[0]).toMatchObject({
      kind: 'shape',
      presetGeometry: 'roundRect',
      fill: '#1d4ed8',
      verticalAlign: 'middle',
      box: { x: 10, y: 10, w: 50, h: 20 }
    })
    expect(
      slide.elements[0].kind === 'shape' && slide.elements[0].paragraphs[0].runs[0]
    ).toMatchObject({
      text: 'Architecture Deck',
      fontSizePt: 28,
      bold: true,
      color: '#ffffff'
    })
    expect(slide.elements[1]).toMatchObject({
      kind: 'image',
      src: 'blob:pptx-image-1',
      box: { x: 50, y: 50, w: 25, h: 25 }
    })
    expect(slide.elements[2]).toMatchObject({
      kind: 'table',
      columnWidthsPct: [50, 50]
    })
  })
})
