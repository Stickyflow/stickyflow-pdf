// Makes a demo paper: a classic two-column article whose figures are stickyflow drawings. Each figure is a picture in the PDF, and the
// extension draws it live in the same place.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFOperator,
  PDFString,
  StandardFonts,
  rgb,
  type PDFDict,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'
import { renderBound } from 'stickyflow/binding'
import { gallery, galleryPath } from './gallery'
import { withoutControls } from './print'
import { EMBED_NAME, HINT_LAYER, type EmbeddedFigure, type StickyflowEmbed } from '../src/embed'

const OUT = process.argv[2] ?? resolve('out')
const FILE = 'live-figures-paper.pdf'
const TITLE = 'Figures that answer back: live drawings inside portable documents'

// A4, with the measure of a classic two-column article.
const W = 595.28
const H = 841.89
const MARGIN_X = 54
const TOP = H - 64
const BOTTOM = 66
const GUTTER = 20
const TEXT_W = W - 2 * MARGIN_X
const COL_W = (TEXT_W - GUTTER) / 2

const BODY = 9.6
const LEAD = 11.6
const INK = rgb(0.08, 0.08, 0.08)
const GREY = rgb(0.35, 0.35, 0.35)
const RULE = rgb(0.2, 0.2, 0.2)
const HINT = rgb(0.15, 0.36, 0.86)

interface Fonts {
  roman: PDFFont
  bold: PDFFont
  italic: PDFFont
  boldItalic: PDFFont
  mono: PDFFont
}

// A run of text in one font; *words* are set in italic and **words** in bold. A run glued to the one before it has no space between them.
interface Word {
  text: string
  font: PDFFont
  glue?: boolean
}

function words(text: string, fonts: Fonts, base: PDFFont = fonts.roman): Word[] {
  const out: Word[] = []
  let italic = false
  let bold = false
  let buffer = ''
  let glue = false
  const font = () => (bold ? fonts.bold : italic ? (base === fonts.italic ? fonts.roman : fonts.italic) : base)
  const flush = (nextGlue: boolean) => {
    if (buffer) out.push({ text: buffer, font: font(), glue })
    buffer = ''
    glue = nextGlue
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '*') {
      flush(buffer !== '' || glue)
      if (text[index + 1] === '*') {
        bold = !bold
        index++
      } else {
        italic = !italic
      }
    } else if (/\s/.test(char)) {
      flush(false)
    } else {
      buffer += char
    }
  }
  flush(false)
  return out
}

type Line = { items: Word[]; width: number; last: boolean }

function wordWidth(word: Word, size: number): number {
  return word.font.widthOfTextAtSize(word.text, size)
}

function breakLines(list: Word[], width: number, size: number, firstIndent = 0): Line[] {
  const space = list[0]?.font.widthOfTextAtSize(' ', size) ?? size * 0.25
  const lines: Line[] = []
  let current: Word[] = []
  let used = 0
  let limit = width - firstIndent
  for (const word of list) {
    const w = wordWidth(word, size)
    const gap = current.length === 0 || word.glue ? 0 : space
    if (current.length > 0 && used + gap + w > limit && !word.glue) {
      lines.push({ items: current, width: used, last: false })
      current = []
      used = 0
      limit = width
    }
    used += (current.length === 0 || word.glue ? 0 : space) + w
    current.push(word)
  }
  if (current.length) lines.push({ items: current, width: used, last: true })
  return lines
}

// A line is set as few runs of text as its fonts allow, and justified with the spacing of words, so that a reader selects it as one line.
function drawLine(page: PDFPage, line: Line, x: number, y: number, width: number, size: number, justify: boolean, color = INK): void {
  const gaps = line.items.filter((item, index) => index > 0 && !item.glue).length
  const extra = justify && !line.last && gaps > 0 ? (width - line.width) / gaps : 0
  const runs: { font: PDFFont; text: string }[] = []
  line.items.forEach((item, index) => {
    const gap = index > 0 && !item.glue ? ' ' : ''
    const last = runs[runs.length - 1]
    if (last && last.font === item.font) {
      last.text += gap + item.text
    } else {
      if (last) last.text += gap
      runs.push({ font: item.font, text: item.text })
    }
  })
  page.pushOperators(PDFOperator.of('Tw' as never, [PDFNumber.of(extra)]))
  let cursor = x
  for (const run of runs) {
    page.drawText(run.text, { x: cursor, y, size, font: run.font, color })
    cursor += run.font.widthOfTextAtSize(run.text, size) + (run.text.split(' ').length - 1) * extra
  }
  page.pushOperators(PDFOperator.of('Tw' as never, [PDFNumber.of(0)]))
}

// What the article is made of, in reading order.
type Block =
  | { kind: 'section'; number: string; title: string; level?: 2 }
  | { kind: 'paragraph'; text: string; indent?: boolean }
  | { kind: 'figure'; id: string; caption: string; span: 'page' | 'column' }
  | { kind: 'listing'; caption: string; code: string }
  | { kind: 'equation'; parts: [string, keyof Fonts | 'sub'][]; number: number }
  | { kind: 'table'; caption: string; head: string[]; rows: string[][] }
  | { kind: 'references'; items: string[] }

interface FigureSource {
  sfl: string
  controls?: string
  data?: Record<string, unknown>
  picture?: string
  assets?: Record<string, string>
  width: number
}

function pictureOf(source: FigureSource): { png: Uint8Array; aspect: number } {
  if (source.picture) {
    const png = readFileSync(source.picture)
    return { png, aspect: png.readUInt32BE(16) / png.readUInt32BE(20) }
  }
  // Bound, so that texts that read data or parameters show their values in print as well.
  const { svg: drawn } = renderBound(source.sfl, { data: (source.data ?? {}) as never, padding: 0 })
  const svg = withoutControls(drawn)
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1800 }, background: 'white', font: { loadSystemFonts: true } })
  const image = resvg.render()
  return { png: image.asPng(), aspect: image.width / image.height }
}

const FIGURES: Record<string, FigureSource> = {
  revenue: {
    sfl: gallery('pdf/revenue.sfl'),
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
    width: TEXT_W * 0.86,
  },
  section: { sfl: gallery('planner/section-study.sfl'), width: TEXT_W * 0.66 },
  city: { sfl: gallery('planner/city-block.sfl'), width: TEXT_W * 0.84 },
  robots: {
    sfl: gallery('space3d/robot-line.sfl'),
    controls: gallery('pdf/robot-controls.sfl'),
    picture: galleryPath('space3d/robot-line.png'),
    assets: { '/playground/models/robot.glb': galleryPath('space3d/robot.glb') },
    width: TEXT_W * 0.62,
  },
}

const LISTING = `Parameters building {
  floors: 6 // 2..9 step 1, Floors
  bay: 6    // 4..8 step 0.5, Bay width, m
  levelPx: floorHeight * scale
}

Component floorsControl {
  type: slider
  value: <-> building.floors
  min: 2
  max: 9
}

Text floorsLabel {
  text: <- "Floors " + building.floors
}`

const ABSTRACT =
  'A figure in a paper is usually the last picture of an analysis that the reader can no longer touch. We describe a way to ship the analysis itself: every figure is written as a short drawing source with its data and its parameters, and that source travels inside the PDF next to the printed picture. A reader without help sees the picture. A reader with a small viewer sees the same figure drawn live in the same place, with its controls inside the drawing, and can change the growth of a forecast, the floors of a building or the rows of a production hall. We show four figures of increasing weight, from a bar chart to a three-dimensional scene, and report how fast they answer when a control is moved.'

const BLOCKS: Block[] = [
  { kind: 'section', number: '1', title: 'Introduction' },
  {
    kind: 'paragraph',
    text: 'Papers are read long after they were written, and they are read by people who want to ask their own questions. A chart of revenue invites the question of what happens with another growth rate; a section through a building invites the question of what one more floor would do. The printed figure answers neither. The reader has to find the data, rebuild the chart and hope that the result matches what the authors drew.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'The portable document format is the medium in which most of this work is exchanged, and it is very good at one thing: a page looks the same everywhere. That is the reason it is used, and it is also the reason why figures in it are frozen. Scripts inside documents exist, but readers treat them differently, many ignore them, and a figure that only works in some readers is worse than a picture that works in all of them.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'This paper takes another path. The page stays exactly as it is. Next to each picture the document carries the *source* of the figure, a few dozen lines that describe what is drawn, where its data comes from and which of its numbers can be changed. A viewer that knows this source replaces the picture by the living figure; every other reader shows the picture and a short note on how to see more. Nothing is lost for anyone, and the figure that answers back is always the figure the authors wrote.',
  },
  { kind: 'figure', id: 'revenue', span: 'page', caption: 'Revenue by quarter, with the plan for the next year. The slider below the chart sets the growth of the plan; the bars of the plan and the sum follow while it moves. The data of the six quarters travels with the figure.' },
  { kind: 'section', number: '2', title: 'Related approaches' },
  {
    kind: 'paragraph',
    text: 'The wish to let readers touch a figure is old. Essays on the web have shown for many years what a text can be when its numbers can be dragged and its diagrams follow [2]. They live on web pages, however, and a web page is a poor archive: it depends on a server, on scripts that change and on links that break. Papers are still exchanged as PDF because a PDF does not depend on any of these.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Inside the PDF itself, two routes have been tried. Form fields and document scripts can change what a page shows, but each reader supports a different part of them, and a figure has to be rebuilt from boxes and fields that were made for forms, not for drawings. Embedded media can carry a three-dimensional model or a movie, but they are opaque: they cannot be bound to the data of the paper, and they cannot be read as text.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Computational notebooks take the opposite route and ship the whole analysis. They are excellent for the work itself and heavy for the reader of a paper, who wants the argument and a handful of figures, not an environment to run. The approach here sits between these routes. It ships no more than the figure, keeps the page intact for every reader, and leaves the figure readable as text, so that good design of figures, in the sense of [3], is not traded for interaction.',
  },
  { kind: 'section', number: '3', title: 'Figures as sources' },
  {
    kind: 'paragraph',
    text: 'Each figure is written in a small drawing language. A file names the shapes, texts and paths of the figure, places them on a sheet and styles them. Two parts of the language make a figure more than a picture. *Data sources* declare the rows a figure is drawn from, so a chart can be bound to a table instead of to fixed bars. *Parameters* name the numbers a figure is computed from, so that a building can be drawn from its floors, bays and heights instead of from a fixed set of lines.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Since the latest version of the language, a block of parameters is also a record that the rest of the figure can read and write. A text reads a parameter with a one-way binding, a slider writes it with a two-way binding, and the figure is made again from its source whenever a parameter changes. Listing 1 shows the essential lines of the section study in Figure 2.',
  },
  { kind: 'listing', caption: 'The parameters of the section study, a slider that writes one of them, and a label that reads it.', code: LISTING },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Making the figure again is cheap enough to happen while the slider is dragged: the source is parsed once, and each change replaces only the numbers of the parameters before the figure is expanded, laid out and drawn. Changes that arrive faster than the screen can show them are folded into one, so a figure never falls behind the hand that moves it.',
  },
  { kind: 'section', number: '4', title: 'Carrying a figure in a PDF' },
  {
    kind: 'paragraph',
    text: 'A document carries its figures as one attached file. For every figure it holds the page, the rectangle of the picture in points, the source, the data, and the names of further files such as three-dimensional models, which are attached as well. The attachment does not change how the page is drawn, so the document stays valid, small and printable.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'The viewer places a figure over its picture with the transform of the page. For a page drawn at scale *s* whose rectangle starts at the left edge *x*0 and the upper edge *y*0, a point of the PDF lands on the screen at',
  },
  {
    kind: 'equation',
    number: 1,
    parts: [
      ['x', 'italic'],
      ["' = s (", 'roman'],
      ['x', 'italic'],
      [' – ', 'roman'],
      ['x', 'italic'],
      ['0', 'sub'],
      ['),    ', 'roman'],
      ['y', 'italic'],
      ["' = s (", 'roman'],
      ['y', 'italic'],
      ['0', 'sub'],
      [' – ', 'roman'],
      ['y', 'italic'],
      [')', 'roman'],
    ],
  },
  {
    kind: 'paragraph',
    text: 'and the figure is given the rectangle of its picture as a share of the page, so it keeps its place at every zoom and rotation without being placed again.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'A reader without the viewer should still learn that there is more. Every figure carries a short note above its picture, set on an optional layer of the document. Ordinary readers show the layer; the viewer hides it, because there the figure speaks for itself.',
  },
  { kind: 'figure', id: 'section', span: 'page', caption: 'Section study. The section is computed from five parameters: floors, bays, the width of a bay, the height of a floor and the step of the slabs. The sliders in the band below the drawing are part of the figure and write the parameters directly.' },
  { kind: 'section', number: '5', title: 'Four figures' },
  { kind: 'section', number: '5.1', title: 'A chart bound to data', level: 2 },
  {
    kind: 'paragraph',
    text: 'Figure 1 is the simplest case. The bars are bound to six rows of sales, and the plan for the next year is computed from the last quarter and a growth rate. The growth rate is a slider inside the chart. The reader can try a careful and a bold plan and see the sum change, without leaving the page and without a copy of the data.',
  },
  { kind: 'section', number: '5.2', title: 'A drawing computed from its parameters', level: 2 },
  {
    kind: 'paragraph',
    text: 'The section study in Figure 2 is not a chart at all. It is a technical drawing: slabs, columns, the stair, the levels on the right and the light falling in from the left. Every one of these lines is computed from five parameters, and the controls for them sit in a band at the foot of the drawing. Adding a floor adds a slab, a flight of stairs, a level mark and a person in the room, and moves the light.',
  },
  { kind: 'section', number: '5.3', title: 'A plan from repeated parts', level: 2 },
  {
    kind: 'paragraph',
    text: 'Figure 3 draws a district of blocks around a hall. The blocks are repeats of one block, the streets are the gaps between them, and the number of storeys sets the shade of each roof. It is the heaviest of the flat figures: a change of the number of blocks makes several hundred shapes anew.',
  },
  { kind: 'figure', id: 'city', span: 'page', caption: 'City block. A district of blocks around a central hall. The number of blocks, the width of the streets, the depth of a block and the storeys are parameters, and their sliders sit in the band below the plan.' },
  { kind: 'section', number: '5.4', title: 'A scene in three dimensions', level: 2 },
  {
    kind: 'paragraph',
    text: 'The last figure leaves the plane. Figure 4 is a hall of robots, drawn from one model that is repeated in rows. The model travels as an attachment of the document. In the viewer the scene can be turned and zoomed, single robots can be moved, and the rows, their distance and the turn of each robot are parameters. In print the figure is a rendered view of the same scene.',
  },
  { kind: 'figure', id: 'robots', span: 'page', caption: 'Robot line. A production hall in three dimensions, made from one attached model in a repeat. Drag to turn the scene, and change rows, distance and turn with the sliders below it, which are part of the figure.' },
  { kind: 'section', number: '6', title: 'Writing a live figure' },
  {
    kind: 'paragraph',
    text: 'A live figure is written the way a static one is drawn, only that its numbers get names. An author starts from the picture: the sheet, the shapes, the labels. Where a number is a choice rather than a fact, such as the width of a bay or the growth of a plan, it moves into the block of parameters and the drawing refers to it by name. Data that was typed into the figure moves into a data source. At every step the figure can be looked at, and at no step does it stop being a picture.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'The controls come last. A parameter gets a range and a step in a comment next to it, and from that a viewer can offer a slider without any further work. When the author wants the controls to be part of the figure, they are drawn into it like any other shape and bound to the parameter with two arrows. All figures in this paper do this, so their controls share the style of the drawing they belong to, and print with it.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Because the figure is text, it can be kept in the same repository as the paper, compared line by line between versions and reviewed like the prose around it. A reviewer who doubts a figure can open its source, find the parameter in question and move it, instead of asking the authors for another plot.',
  },
  { kind: 'section', number: '7', title: 'Reading, sharing and archiving' },
  {
    kind: 'paragraph',
    text: 'The document that leaves the author is one file. It can be sent, uploaded to a preprint server, attached to a review or printed, and none of these steps needs to know about the figures. A reader who opens it with the viewer gets the full reader of a PDF, with pages, zoom, search, contents and printing, and the figures come alive in their places on the page. Selecting and searching the text works as before, because the text of the page is untouched.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'What the reader changes stays with the reader. Moving a slider changes the figure on the screen, not the document; closing it brings back the figure as the authors left it. This is deliberate. A paper is a statement of its authors, and a figure that silently kept the last reader’s choices would no longer be theirs. A later version may let a reader save a state of a figure as a link, so that it can be pointed at in a discussion without changing the paper.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Archives are the strongest argument for keeping the picture. A file read in twenty years may meet no viewer that knows the figures, but it will still show every picture and every caption. The source stays inside the file as plain text, and the language is specified openly, so a later program can bring the figures back without guessing.',
  },
  { kind: 'section', number: '8', title: 'How fast a figure answers' },
  {
    kind: 'paragraph',
    text: 'A control only feels like part of a figure when the figure follows it at once. We measured the time from a change of a control to the next drawn frame in a browser without graphics hardware, which is a slow case. Table 1 shows the results. The section study follows a drag smoothly; the city block, with several hundred shapes, takes about a tenth of a second per step, and most of that time is spent replacing the drawing on the page rather than computing it.',
  },
  {
    kind: 'table',
    caption: 'Time from a change of a control to the next drawn frame, in milliseconds, in a browser drawing in software.',
    head: ['Figure', 'Shapes', 'Per step'],
    rows: [
      ['Section study (Fig. 2)', 'about 200', '33'],
      ['Robot line (Fig. 4)', '1 model, repeated', '65 – 80'],
      ['City block (Fig. 3)', 'several hundred', 'about 100'],
    ],
  },
  {
    kind: 'paragraph',
    text: 'For the city block the steps of a drag are folded into one per frame, so the figure stays with the pointer even when a single step is slow. Replacing only the shapes that changed, instead of the whole drawing, is the obvious next improvement.',
  },
  { kind: 'section', number: '9', title: 'Limits' },
  {
    kind: 'paragraph',
    text: 'The approach needs a viewer that knows the figures. Without it the reader gets the picture and the note, which is no worse than a paper today, but also no better. The figures are as trustworthy as their sources; since the source is plain text inside the document, it can be read, checked and cited like any other part of the paper. Archives keep the picture and the source together, so a figure can be brought back to life years later by any program that reads the language.',
  },
  { kind: 'section', number: '10', title: 'Outlook' },
  {
    kind: 'paragraph',
    text: 'Three directions follow from the figures in this paper. The first is speed: the drawing is replaced as a whole after every change, and replacing only what changed would make even the heaviest flat figure follow a drag at the rate of the screen. The second is states that can be shared. A reader who found an interesting setting of a figure should be able to send it as a link that opens the paper with that setting, while the paper itself stays as its authors wrote it.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'The third direction concerns writing. Today the author decides which numbers of a figure are parameters and draws the controls by hand. A tool that offers this step, by suggesting the numbers a reader would most likely want to change and placing controls for them in the style of the figure, would bring live figures to authors who would never write a parameter block themselves.',
  },
  {
    kind: 'paragraph',
    indent: true,
    text: 'Beyond single papers, the same file could carry figures that refer to each other: a chart whose selection highlights the matching rows of a table on another page, or a plan whose blocks are linked to their sections. The language already binds figures to shared data sources, so such links are a question of the viewer rather than of the format.',
  },
  { kind: 'section', number: '11', title: 'Conclusion' },
  {
    kind: 'paragraph',
    text: 'A figure that carries its own source can be printed, archived and read like any other figure, and it can still answer when a reader asks. Four figures, from a chart to a scene in three dimensions, show that the same small language covers the range of figures found in papers, and that a figure made again on every change is fast enough to feel direct.',
  },
  {
    kind: 'references',
    items: [
      'ISO 32000-2:2020. Document management – Portable document format – Part 2: PDF 2.0. International Organization for Standardization, 2020.',
      'B. Victor. Explorable Explanations. worrydream.com, 2011.',
      'E. R. Tufte. The Visual Display of Quantitative Information. Graphics Press, 1983.',
      'Stickyflow. SFL Specification, version 1.11. stickyflow.org, 2026.',
    ],
  },
]

class Layout {
  page!: PDFPage
  pages: PDFPage[] = []
  column = 0
  y = TOP
  columnTop = TOP
  queued: Block[] = []
  figureCount = 0
  listingCount = 0
  tableCount = 0
  embedded: EmbeddedFigure[] = []
  outline: { title: string; level: number; page: PDFPage; y: number }[] = []
  pictures = new Map<string, { png: Uint8Array; aspect: number }>()

  constructor(
    readonly pdf: PDFDocument,
    readonly fonts: Fonts,
    readonly layer: PDFRef,
  ) {}

  firstBottom = BOTTOM

  // The first column of the first page ends above the footnote.
  get bottom(): number {
    return this.pages.length === 1 && this.column === 0 ? this.firstBottom : BOTTOM
  }

  get x(): number {
    return MARGIN_X + this.column * (COL_W + GUTTER)
  }

  newPage(): void {
    this.page = this.pdf.addPage([W, H])
    this.pages.push(this.page)
    this.page.node.Resources()!.set(PDFName.of('Properties'), this.pdf.context.obj({ Hint: this.layer }))
    this.column = 0
    this.y = TOP
    this.columnTop = TOP
    const number = this.pages.length
    this.page.drawText(String(number), { x: W / 2 - this.fonts.roman.widthOfTextAtSize(String(number), 9) / 2, y: 36, size: 9, font: this.fonts.roman, color: INK })
    if (number > 1) {
      const head = 'Figures that answer back'
      this.page.drawText(head, { x: MARGIN_X, y: H - 40, size: 8.5, font: this.fonts.italic, color: GREY })
      const right = 'Stickyflow · 2026'
      this.page.drawText(right, { x: W - MARGIN_X - this.fonts.italic.widthOfTextAtSize(right, 8.5), y: H - 40, size: 8.5, font: this.fonts.italic, color: GREY })
      this.page.drawLine({ start: { x: MARGIN_X, y: H - 46 }, end: { x: W - MARGIN_X, y: H - 46 }, thickness: 0.4, color: GREY })
    }
    // The figures that waited go to the top, as many as leave room for text below them.
    while (this.queued.length) {
      const block = this.queued[0] as Extract<Block, { kind: 'figure' }>
      if (this.columnTop !== TOP && this.columnTop - this.figureHeight(block) < BOTTOM + 200) break
      this.queued.shift()
      this.placeFigure(block)
    }
  }

  nextColumn(): void {
    if (this.column === 0) {
      this.column = 1
      this.y = this.columnTop
    } else {
      this.newPage()
    }
  }

  room(height: number): void {
    if (this.y - height < this.bottom) this.nextColumn()
  }

  atPageStart(): boolean {
    return this.column === 0 && this.y === this.columnTop
  }

  // A figure across both columns goes to the top of a page: this one if nothing is set on it yet, otherwise the next.
  figure(block: Extract<Block, { kind: 'figure' }>): void {
    if (this.atPageStart()) this.placeFigure(block)
    else this.queued.push(block)
  }

  figureHeight(block: Extract<Block, { kind: 'figure' }>): number {
    const source = FIGURES[block.id]
    const picture = this.pictures.get(block.id) ?? pictureOf(source)
    this.pictures.set(block.id, picture)
    return source.width / picture.aspect + 60
  }

  placeFigure(block: Extract<Block, { kind: 'figure' }>): void {
    const source = FIGURES[block.id]
    const picture = this.pictures.get(block.id) ?? pictureOf(source)
    this.pictures.set(block.id, picture)
    this.figureCount++
    const number = this.figureCount
    const width = source.width
    const height = width / picture.aspect
    const x = MARGIN_X + (TEXT_W - width) / 2
    const top = this.columnTop - 14
    const y = top - height
    this.pendingImages.push({ page: this.page, png: picture.png, x, y, width, height })
    this.hint(this.page, x + width, top + 3)
    const caption = breakLines(
      [{ text: `Figure ${number}.`, font: this.fonts.bold }, ...words(block.caption, this.fonts)],
      TEXT_W,
      8.6,
    )
    let lineY = y - 14
    for (const line of caption) {
      drawLine(this.page, line, MARGIN_X, lineY, TEXT_W, 8.6, true)
      lineY -= 10.4
    }
    const asset: Record<string, string> = {}
    for (const [name, file] of Object.entries(source.assets ?? {})) asset[name] = basename(file)
    this.embedded.push({
      page: this.pages.length - 1,
      rect: [x, y, width, height],
      sfl: source.sfl,
      controls: source.controls,
      data: source.data,
      assets: Object.keys(asset).length ? asset : undefined,
    })
    this.columnTop = lineY - 10
    this.page.drawLine({ start: { x: MARGIN_X, y: this.columnTop + 4 }, end: { x: W - MARGIN_X, y: this.columnTop + 4 }, thickness: 0.4, color: RULE })
    this.columnTop -= 10
    this.y = this.columnTop
  }

  pendingImages: { page: PDFPage; png: Uint8Array; x: number; y: number; width: number; height: number }[] = []

  // The note above a figure, on the layer that the viewer of the extension hides.
  hint(page: PDFPage, right: number, y: number): void {
    const text = 'Interactive figure: open this PDF with the stickyflow extension'
    const size = 7.4
    const width = this.fonts.italic.widthOfTextAtSize(text, size)
    page.pushOperators(PDFOperator.of('BDC' as never, [PDFName.of('OC'), PDFName.of('Hint')]))
    page.drawText(text, { x: right - width, y, size, font: this.fonts.italic, color: HINT })
    page.pushOperators(PDFOperator.of('EMC' as never))
    const link = this.pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [right - width, y - 2, right, y + size],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://stickyflow.org') },
    })
    page.node.addAnnot(this.pdf.context.register(link))
  }

  section(block: Extract<Block, { kind: 'section' }>): void {
    const size = block.level === 2 ? 9.8 : 11
    const font = block.level === 2 ? this.fonts.boldItalic : this.fonts.bold
    const before = block.level === 2 ? 8 : 12
    if (!this.atColumnStart()) this.y -= before
    this.room(size + 3 * LEAD)
    if (block.number) this.page.drawText(block.number, { x: this.x, y: this.y - size, size, font, color: INK })
    const offset = block.number ? (block.level === 2 ? 22 : 16) : 0
    this.page.drawText(block.title, { x: this.x + offset, y: this.y - size, size, font, color: INK })
    this.outline.push({ title: `${block.number}  ${block.title}`, level: block.level ?? 1, page: this.page, y: this.y + 4 })
    this.y -= size + 6
    this.afterHeading = true
  }

  afterHeading = false

  atColumnStart(): boolean {
    return this.y === this.columnTop
  }

  paragraph(block: Extract<Block, { kind: 'paragraph' }>): void {
    const indent = block.indent && !this.afterHeading ? 12 : 0
    this.afterHeading = false
    const lines = breakLines(words(block.text, this.fonts), COL_W, BODY, indent)
    lines.forEach((line, index) => {
      // No single first line at the foot of a column, and no single last line at the top of the next.
      const left = lines.length - index
      if (index === 0 && this.y - 2 * LEAD < this.bottom) this.nextColumn()
      else if (left === 2 && this.y - 2 * LEAD < this.bottom && lines.length > 2) this.nextColumn()
      else this.room(LEAD)
      drawLine(this.page, line, this.x + (index === 0 ? indent : 0), this.y - BODY, COL_W - (index === 0 ? indent : 0), BODY, true)
      this.y -= LEAD
    })
    this.y -= 2
  }

  listing(block: Extract<Block, { kind: 'listing' }>): void {
    this.afterHeading = false
    const size = 7.2
    const lead = 8.8
    const code = block.code.split('\n')
    this.listingCount++
    const caption = breakLines([{ text: `Listing ${this.listingCount}.`, font: this.fonts.bold }, ...words(block.caption, this.fonts)], COL_W, 8.6)
    const height = code.length * lead + 12 + caption.length * 10.4 + 8
    this.y -= 4
    this.room(height)
    const top = this.y
    this.page.drawRectangle({ x: this.x, y: top - code.length * lead - 10, width: COL_W, height: code.length * lead + 10, color: rgb(0.955, 0.955, 0.95) })
    this.page.drawLine({ start: { x: this.x, y: top }, end: { x: this.x + COL_W, y: top }, thickness: 0.5, color: RULE })
    this.page.drawLine({ start: { x: this.x, y: top - code.length * lead - 10 }, end: { x: this.x + COL_W, y: top - code.length * lead - 10 }, thickness: 0.5, color: RULE })
    code.forEach((line, index) => {
      this.page.drawText(line, { x: this.x + 8, y: top - 5 - (index + 1) * lead + 1.6, size, font: this.fonts.mono, color: INK })
    })
    this.y = top - code.length * lead - 10 - 12
    for (const line of caption) {
      drawLine(this.page, line, this.x, this.y, COL_W, 8.6, true)
      this.y -= 10.4
    }
    this.y -= 6
  }

  equation(block: Extract<Block, { kind: 'equation' }>): void {
    this.afterHeading = false
    this.room(LEAD * 2)
    const size = BODY + 0.4
    let width = 0
    for (const [text, kind] of block.parts) width += (kind === 'sub' ? this.fonts.roman : this.fonts[kind]).widthOfTextAtSize(text, kind === 'sub' ? size * 0.7 : size)
    let cursor = this.x + (COL_W - width) / 2
    const y = this.y - LEAD - 2
    for (const [text, kind] of block.parts) {
      const font = kind === 'sub' ? this.fonts.roman : this.fonts[kind]
      const s = kind === 'sub' ? size * 0.7 : size
      this.page.drawText(text, { x: cursor, y: kind === 'sub' ? y - 2.2 : y, size: s, font, color: INK })
      cursor += font.widthOfTextAtSize(text, s)
    }
    const tag = `(${block.number})`
    this.page.drawText(tag, { x: this.x + COL_W - this.fonts.roman.widthOfTextAtSize(tag, BODY), y, size: BODY, font: this.fonts.roman, color: INK })
    this.y -= LEAD * 2 + 2
  }

  table(block: Extract<Block, { kind: 'table' }>): void {
    this.afterHeading = false
    this.tableCount++
    const size = 8.4
    const lead = 11
    const caption = breakLines([{ text: `Table ${this.tableCount}.`, font: this.fonts.bold }, ...words(block.caption, this.fonts)], COL_W, 8.6)
    const height = caption.length * 10.4 + 8 + (block.rows.length + 1) * lead + 12
    this.y -= 6
    this.room(height)
    for (const line of caption) {
      drawLine(this.page, line, this.x, this.y - 8.6, COL_W, 8.6, true)
      this.y -= 10.4
    }
    this.y -= 6
    const columns = [0, COL_W * 0.5, COL_W]
    const rule = (weight: number) => this.page.drawLine({ start: { x: this.x, y: this.y }, end: { x: this.x + COL_W, y: this.y }, thickness: weight, color: INK })
    const row = (cells: string[], font: PDFFont) => {
      cells.forEach((cell, index) => {
        const w = font.widthOfTextAtSize(cell, size)
        const x = index === 0 ? this.x : index === cells.length - 1 ? this.x + columns[2] - w : this.x + columns[1]
        this.page.drawText(cell, { x, y: this.y - lead + 2.5, size, font, color: INK })
      })
      this.y -= lead
    }
    rule(0.8)
    row(block.head, this.fonts.bold)
    rule(0.4)
    for (const cells of block.rows) row(cells, this.fonts.roman)
    rule(0.8)
    this.y -= 10
  }

  references(block: Extract<Block, { kind: 'references' }>): void {
    this.section({ kind: 'section', number: '', title: 'References' })
    this.afterHeading = false
    block.items.forEach((item, index) => {
      const label = `[${index + 1}]`
      const lines = breakLines(words(item, this.fonts), COL_W - 16, 8.4)
      this.room(lines.length * 10)
      this.page.drawText(label, { x: this.x, y: this.y - 8.4, size: 8.4, font: this.fonts.roman, color: INK })
      for (const line of lines) {
        drawLine(this.page, line, this.x + 16, this.y - 8.4, COL_W - 16, 8.4, false)
        this.y -= 10
      }
      this.y -= 2
    })
  }
}

// The bookmarks of the document, for the contents of a viewer.
function addOutline(pdf: PDFDocument, entries: Layout['outline']): void {
  const root = pdf.context.obj({ Type: 'Outlines' }) as PDFDict
  const rootRef = pdf.context.register(root)
  type Node = { ref: PDFRef; dict: PDFDict; children: Node[] }
  const top: Node[] = []
  let last: Node | null = null
  for (const entry of entries) {
    const dest = PDFArray.withContext(pdf.context)
    dest.push(entry.page.ref)
    dest.push(PDFName.of('XYZ'))
    dest.push(PDFNumber.of(0))
    dest.push(PDFNumber.of(entry.y))
    dest.push(PDFNull)
    const dict = pdf.context.obj({ Title: PDFString.of(entry.title.trim()), Dest: dest }) as PDFDict
    const node: Node = { ref: pdf.context.register(dict), dict, children: [] }
    if (entry.level === 2 && last) last.children.push(node)
    else {
      top.push(node)
      last = node
    }
  }
  const link = (nodes: Node[], parent: PDFRef, parentDict: PDFDict) => {
    nodes.forEach((node, index) => {
      node.dict.set(PDFName.of('Parent'), parent)
      if (index > 0) node.dict.set(PDFName.of('Prev'), nodes[index - 1].ref)
      if (index < nodes.length - 1) node.dict.set(PDFName.of('Next'), nodes[index + 1].ref)
      if (node.children.length) link(node.children, node.ref, node.dict)
    })
    if (nodes.length) {
      parentDict.set(PDFName.of('First'), nodes[0].ref)
      parentDict.set(PDFName.of('Last'), nodes[nodes.length - 1].ref)
      parentDict.set(PDFName.of('Count'), PDFNumber.of(nodes.length))
    }
  }
  link(top, rootRef, root)
  pdf.catalog.set(PDFName.of('Outlines'), rootRef)
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}

async function make(): Promise<void> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(TITLE)
  pdf.setAuthor('Stickyflow')
  pdf.setSubject('Live figures inside portable documents')
  pdf.setKeywords(['interactive figures', 'data binding', 'parameters', 'PDF'])
  const fonts: Fonts = {
    roman: await pdf.embedFont(StandardFonts.TimesRoman),
    bold: await pdf.embedFont(StandardFonts.TimesRomanBold),
    italic: await pdf.embedFont(StandardFonts.TimesRomanItalic),
    boldItalic: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
    mono: await pdf.embedFont(StandardFonts.Courier),
  }
  const layer = pdf.context.register(pdf.context.obj({ Type: 'OCG', Name: PDFString.of(HINT_LAYER) }))
  pdf.catalog.set(PDFName.of('OCProperties'), pdf.context.obj({ OCGs: [layer], D: { ON: [layer], Order: [layer] } }))

  const layout = new Layout(pdf, fonts, layer)
  layout.newPage()
  const page = layout.page

  // Title block, across the page.
  let y = TOP - 18
  for (const line of breakLines(words(TITLE, fonts, fonts.bold), TEXT_W * 0.8, 17)) {
    const lineWidth = line.width
    drawLine(page, line, (W - lineWidth) / 2, y, lineWidth, 17, false)
    y -= 21
  }
  y -= 4
  const center = (text: string, font: PDFFont, size: number, color = INK) => {
    page.drawText(text, { x: (W - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color })
    y -= size + 4
  }
  center('Dirk Queck', fonts.roman, 11.5)
  center('Stickyflow', fonts.italic, 9.5, GREY)
  center('November 2026', fonts.roman, 9, GREY)
  y -= 14
  page.drawText('Abstract', { x: (W - fonts.bold.widthOfTextAtSize('Abstract', 9.6)) / 2, y, size: 9.6, font: fonts.bold, color: INK })
  y -= 14
  const abstractWidth = TEXT_W - 72
  for (const line of breakLines(words(ABSTRACT, fonts), abstractWidth, 9)) {
    drawLine(page, line, MARGIN_X + 36, y, abstractWidth, 9, true)
    y -= 11
  }
  y -= 4
  const keywords = breakLines(
    [{ text: 'Keywords:', font: fonts.bold }, ...words('interactive figures, data binding, parametric drawings, portable documents, reproducible papers', fonts, fonts.italic)],
    abstractWidth,
    9,
  )
  for (const line of keywords) {
    drawLine(page, line, MARGIN_X + 36, y, abstractWidth, 9, false)
    y -= 11
  }
  y -= 10
  page.drawLine({ start: { x: MARGIN_X, y }, end: { x: W - MARGIN_X, y }, thickness: 0.4, color: RULE })
  layout.columnTop = y - 14
  layout.y = layout.columnTop

  // A footnote on the first page, for every reader.
  const note = 'The figures of this paper are interactive when the PDF is opened with the stickyflow extension. In every other reader they are pictures.'
  const noteLines = breakLines(words(note, fonts), COL_W - 6, 7.6)
  let noteY = BOTTOM - 4 + noteLines.length * 9
  page.drawLine({ start: { x: MARGIN_X, y: noteY + 6 }, end: { x: MARGIN_X + 60, y: noteY + 6 }, thickness: 0.4, color: INK })
  page.drawText('*', { x: MARGIN_X, y: noteY - 6, size: 6, font: fonts.roman, color: INK })
  for (const line of noteLines) {
    drawLine(page, line, MARGIN_X + 6, noteY - 7.6, COL_W - 6, 7.6, true)
    noteY -= 9
  }
  layout.firstBottom = BOTTOM + noteLines.length * 9 + 14

  for (const block of BLOCKS) {
    switch (block.kind) {
      case 'section':
        layout.section(block)
        break
      case 'paragraph':
        layout.paragraph(block)
        break
      case 'figure':
        layout.figure(block)
        break
      case 'listing':
        layout.listing(block)
        break
      case 'equation':
        layout.equation(block)
        break
      case 'table':
        layout.table(block)
        break
      case 'references':
        layout.references(block)
        break
    }
  }
  while (layout.queued.length) layout.newPage()

  for (const image of layout.pendingImages) {
    const embedded = await pdf.embedPng(image.png)
    image.page.drawImage(embedded, { x: image.x, y: image.y, width: image.width, height: image.height })
    image.page.drawRectangle({ x: image.x, y: image.y, width: image.width, height: image.height, borderColor: rgb(0.82, 0.82, 0.82), borderWidth: 0.4 })
  }
  addOutline(pdf, layout.outline)

  for (const source of Object.values(FIGURES)) {
    for (const file of Object.values(source.assets ?? {})) {
      await pdf.attach(readFileSync(file), basename(file), { mimeType: 'model/gltf-binary', description: 'model of a figure' })
    }
  }
  const embed: StickyflowEmbed = { version: 1, figures: layout.embedded }
  await pdf.attach(new TextEncoder().encode(JSON.stringify(embed)), EMBED_NAME, { mimeType: 'application/json', description: 'stickyflow figures' })
  mkdirSync(OUT, { recursive: true })
  writeFileSync(resolve(OUT, FILE), await pdf.save())
  console.log('made', resolve(OUT, FILE), `${layout.pages.length} pages, ${layout.embedded.length} figures`)
}

await make()
