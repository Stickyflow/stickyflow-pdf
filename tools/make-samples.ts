// Makes sample PDFs: each page shows its figure as a picture, carries the SFL of the figure for the extension, and has a note to install
// the extension on a layer that the viewer of the extension hides.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { PDFDocument, PDFName, PDFOperator, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFRef } from 'pdf-lib'
import { render } from 'stickyflow'
import { renderBound } from 'stickyflow/binding'
import { withoutControls } from './print'
import { EMBED_NAME, HINT_LAYER, type EmbeddedFigure, type StickyflowEmbed } from '../src/embed'

const OUT = process.argv[2] ?? resolve('samples/out')
const PAGE: [number, number] = [842, 595]
const INK = rgb(0.06, 0.09, 0.16)
const MUTED = rgb(0.4, 0.45, 0.53)
const EXTENSION_URL = 'https://stickyflow.org'

interface Sample {
  file: string
  title: string
  lead: string
  sfl: string
  // For a 3D scene: its sliders as a drawing of their own.
  controls?: string
  data?: Record<string, unknown>
  rect: [number, number, number, number]
  // A picture to show in place of drawing the SFL, as for a 3D scene, which only a browser draws.
  picture?: string
  // Files the SFL names, by the name it uses, and the file on disk.
  assets?: Record<string, string>
}

function picture(sample: Sample, width: number): Uint8Array {
  const { svg: drawn } = sample.data ? renderBound(sample.sfl, { data: sample.data as never, padding: 0 }) : render(sample.sfl, { padding: 0 })
  const svg = withoutControls(drawn)
  return new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: 'white', font: { loadSystemFonts: true } }).render().asPng()
}

// The note to install the extension, inside an optional content group, so that the viewer of the extension can hide it.
function hint(pdf: PDFDocument, page: PDFPage, layer: PDFRef, bold: PDFFont, regular: PDFFont) {
  const resources = page.node.Resources()!
  const properties = pdf.context.obj({ Hint: layer })
  resources.set(PDFName.of('Properties'), properties)
  const box = { x: 520, y: PAGE[1] - 92, width: 278, height: 52 }
  page.pushOperators(PDFOperator.of('BDC' as never, [PDFName.of('OC'), PDFName.of('Hint')]))
  page.drawRectangle({ ...box, color: rgb(0.93, 0.95, 1), borderColor: rgb(0.23, 0.42, 0.96), borderWidth: 0.8 })
  page.drawText('This figure is interactive.', { x: box.x + 14, y: box.y + 30, size: 11, font: bold, color: INK })
  page.drawText('Open it with the stickyflow extension: stickyflow.org', { x: box.x + 14, y: box.y + 13, size: 9, font: regular, color: MUTED })
  page.pushOperators(PDFOperator.of('EMC' as never))
  const link = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [box.x, box.y, box.x + box.width, box.y + box.height],
    Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(EXTENSION_URL) },
  })
  page.node.addAnnot(pdf.context.register(link))
}

async function makePdf(sample: Sample): Promise<void> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(sample.title)
  const page = pdf.addPage(PAGE)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  page.drawText(sample.title, { x: 56, y: PAGE[1] - 72, size: 24, font: bold, color: INK })
  page.drawText(sample.lead, { x: 56, y: PAGE[1] - 94, size: 11, font: regular, color: MUTED })

  const [x, y, width, height] = sample.rect
  const image = await pdf.embedPng(sample.picture ? readFileSync(sample.picture) : picture(sample, width * 3))
  const scale = Math.min(width / image.width, height / image.height)
  page.drawImage(image, { x, y: y + height - image.height * scale, width: image.width * scale, height: image.height * scale })
  page.drawText('Sample data for a design.', { x: 56, y: 36, size: 9, font: regular, color: MUTED })

  const layer = pdf.context.register(pdf.context.obj({ Type: 'OCG', Name: PDFString.of(HINT_LAYER) }))
  pdf.catalog.set(PDFName.of('OCProperties'), pdf.context.obj({ OCGs: [layer], D: { ON: [layer], Order: [layer] } }))
  hint(pdf, page, layer, bold, regular)

  const assets: Record<string, string> = {}
  for (const [asset, file] of Object.entries(sample.assets ?? {})) {
    const name = file.split('/').pop() as string
    await pdf.attach(readFileSync(file), name, { mimeType: 'model/gltf-binary', description: asset })
    assets[asset] = name
  }
  const figure: EmbeddedFigure = { page: 0, rect: sample.rect, sfl: sample.sfl, controls: sample.controls, data: sample.data, assets }
  const embed: StickyflowEmbed = { version: 1, figures: [figure] }
  await pdf.attach(new TextEncoder().encode(JSON.stringify(embed)), EMBED_NAME, { mimeType: 'application/json', description: 'stickyflow figures' })
  mkdirSync(OUT, { recursive: true })
  writeFileSync(resolve(OUT, sample.file), await pdf.save())
  console.log('made', resolve(OUT, sample.file))
}

const samples: Sample[] = [
  {
    file: 'revenue-interactive.pdf',
    title: 'Revenue by quarter',
    lead: 'Actual revenue, and the plan for next year. Move the slider to change the growth.',
    sfl: readFileSync('samples/revenue.sfl', 'utf8'),
    data: {
      sales: [
        { quarter: 'Q1', amount: 42 },
        { quarter: 'Q2', amount: 55 },
        { quarter: 'Q3', amount: 38 },
        { quarter: 'Q4', amount: 61 },
        { quarter: 'Q5', amount: 70 },
        { quarter: 'Q6', amount: 48 },
      ],
      plan: { growth: 15 },
    },
    rect: [56, 90, 640, 360],
  },
  {
    file: 'building-interactive.pdf',
    title: 'Section study',
    lead: 'A section through a building. Change floors, bays and heights with the controls.',
    sfl: readFileSync('samples/section-study.sfl', 'utf8'),
    rect: [56, 60, 730, 420],
  },
  {
    file: 'city-interactive.pdf',
    title: 'City block',
    lead: 'A district of blocks around a hall. Blocks, streets, depth and storeys are controls.',
    sfl: readFileSync('samples/city-block.sfl', 'utf8'),
    rect: [56, 40, 730, 450],
  },
  {
    file: 'robots-interactive.pdf',
    title: 'Robot line',
    lead: 'A hall of robots in 3D. Turn the scene, and change the rows, the distance and the turn of each robot.',
    sfl: readFileSync('samples/robot-line.sfl', 'utf8'),
    controls: readFileSync('samples/robot-controls.sfl', 'utf8'),
    picture: 'samples/robot-line.png',
    assets: { '/playground/models/robot.glb': 'samples/models/robot.glb' },
    rect: [146, 40, 549, 450],
  },
]

for (const sample of samples) await makePdf(sample)
