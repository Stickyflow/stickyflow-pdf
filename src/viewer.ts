import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { createBindingRuntime, createDataSource, type DataSource } from 'stickyflow/binding'
import { connectInteraction, createViewer } from 'stickyflow/viewer'
import { EMBED_NAME, HINT_LAYER, type EmbeddedFigure, type StickyflowEmbed } from './embed'
import { readParameterControls } from './parameters'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href

const MAX_WIDTH = 1100
const pages = document.getElementById('pages') as HTMLElement
const note = document.getElementById('note') as HTMLElement

function fileUrl(): string | null {
  return new URLSearchParams(location.search).get('file')
}

type Attachments = Record<string, { filename: string; content: Uint8Array }> | null

// Every attachment as a URL of its own, so that a figure can load the files it names.
function attachmentUrls(attachments: Attachments): Map<string, string> {
  return new Map(Object.values(attachments ?? {}).map((item) => [item.filename, URL.createObjectURL(new Blob([item.content]))]))
}

async function readEmbed(attachments: Attachments): Promise<StickyflowEmbed | null> {
  const file = attachments && Object.values(attachments).find((item) => item.filename === EMBED_NAME)
  if (!file) return null
  try {
    const embed = JSON.parse(new TextDecoder().decode(file.content)) as StickyflowEmbed
    return embed.version === 1 ? embed : null
  } catch {
    return null
  }
}

// The figure lives in the place of its picture: drawn by stickyflow, with its data sources and, for a drawing with parameters, a control
// for each of them.
function mountFigure(host: HTMLElement, figure: EmbeddedFigure, files: Map<string, string>): void {
  const stage = document.createElement('div')
  stage.className = 'figure-stage'
  host.append(stage)
  const source = figure.sfl
  const resolveAsset = (asset: string) => files.get(figure.assets?.[asset] ?? '') ?? null
  // A 3D scene can be turned, zoomed and its objects moved, as in the Playground. A flat drawing stays where it is, so the page scrolls over it.
  const scene = /^\s*Scene\s+\w+\s*\{/m.test(source)
  const viewer = createViewer({ container: stage, source, interactive: scene, selectable: false, renderOptions: { padding: 0 }, resolveAsset })
  if (scene) viewer.setMeshEditing(true)

  const runtime = createBindingRuntime(source, { renderOptions: { padding: 0 } })
  const sources: Record<string, DataSource> = {}
  for (const [name, rows] of Object.entries(figure.data ?? {})) {
    if (runtime.graph.contracts.has(name)) {
      sources[name] = createDataSource(rows as never)
      runtime.registerSource(name, sources[name])
    }
  }
  if (runtime.graph.contracts.size > 0) {
    runtime.attach(viewer)
    connectInteraction(viewer, runtime)
  }

  // Controls of its own for the parameters, unless the drawing has them in it already. They write the values to the record of the
  // Parameters block, so the runtime makes the drawing again, at most once a frame.
  const block = /^\s*Parameters\s+(\w+)\s*\{/m.exec(source)?.[1]
  const inDrawing = block ? new RegExp(String.raw`<->\s*${block}\.`).test(source) : false
  const controls = block && !inDrawing ? readParameterControls(source) : []
  if (block && controls.length > 0) {
    const values = createDataSource(Object.fromEntries(controls.map((control) => [control.key, control.value])))
    runtime.registerSource(block, values)
    const panel = document.createElement('div')
    panel.className = 'figure-controls'
    for (const control of controls) {
      const row = document.createElement('label')
      row.className = 'figure-control'
      const name = document.createElement('span')
      name.textContent = control.label
      const value = document.createElement('output')
      value.textContent = String(control.value)
      const input = document.createElement('input')
      input.type = 'range'
      input.min = String(control.min)
      input.max = String(control.max)
      input.step = String(control.step)
      input.value = String(control.value)
      input.addEventListener('input', () => {
        value.textContent = input.value
        values.set({ ...(values.get() as Record<string, number>), [control.key]: Number(input.value) })
      })
      row.append(name, value, input)
      panel.append(row)
    }
    host.append(panel)
  }
  const badge = document.createElement('span')
  badge.className = 'figure-badge'
  badge.textContent = 'Interactive'
  host.append(badge)
}

async function showPage(doc: PDFDocumentProxy, number: number, embed: StickyflowEmbed | null, files: Map<string, string>, hidden: Promise<unknown>): Promise<void> {
  const page = await doc.getPage(number)
  const width = Math.min(MAX_WIDTH, pages.clientWidth - 32)
  const viewport = page.getViewport({ scale: width / page.view[2] })
  const box = document.createElement('section')
  box.className = 'page'
  box.style.width = `${viewport.width}px`
  box.style.height = `${viewport.height}px`
  const canvas = document.createElement('canvas')
  const density = window.devicePixelRatio || 1
  canvas.width = Math.floor(viewport.width * density)
  canvas.height = Math.floor(viewport.height * density)
  box.append(canvas)
  pages.append(box)
  const context = canvas.getContext('2d') as CanvasRenderingContext2D
  await page.render({
    canvasContext: context,
    viewport,
    transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0],
    optionalContentConfigPromise: hidden as never,
  }).promise

  for (const figure of embed?.figures.filter((item) => item.page === number - 1) ?? []) {
    const [x, y, w, h] = figure.rect
    const [left, top, right, bottom] = viewport.convertToViewportRectangle([x, y + h, x + w, y])
    const host = document.createElement('div')
    host.className = 'figure'
    host.style.left = `${Math.min(left, right)}px`
    host.style.top = `${Math.min(top, bottom)}px`
    host.style.width = `${Math.abs(right - left)}px`
    host.style.height = `${Math.abs(bottom - top)}px`
    box.append(host)
    mountFigure(host, figure, files)
  }
}

async function open(): Promise<void> {
  const url = fileUrl()
  if (!url) {
    pages.innerHTML = '<p class="message">Open a PDF to see it here.</p>'
    return
  }
  document.getElementById('name')!.textContent = decodeURIComponent(url.split('/').pop() ?? 'PDF')
  const builtin = document.getElementById('builtin') as HTMLAnchorElement
  builtin.href = `${url}#builtin`
  let bytes: ArrayBuffer
  try {
    bytes = await (await fetch(url)).arrayBuffer()
  } catch {
    pages.innerHTML = url.startsWith('file:')
      ? '<p class="message">To open PDFs from this computer, turn on “Allow access to file URLs” for this extension in chrome://extensions.</p>'
      : '<p class="message">This PDF could not be loaded.</p>'
    return
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise
  const attachments = (await doc.getAttachments()) as Attachments
  const embed = await readEmbed(attachments)
  const files = attachmentUrls(attachments)
  note.textContent = embed ? `${embed.figures.length} interactive figure${embed.figures.length === 1 ? '' : 's'}` : ''
  // The note to install the extension is not needed here.
  const hidden = doc.getOptionalContentConfig().then((config) => {
    for (const [id, group] of Object.entries(config.getGroups() ?? {})) {
      if ((group as { name?: string }).name === HINT_LAYER) config.setVisibility(id, false)
    }
    return config
  })
  for (let number = 1; number <= doc.numPages; number++) {
    await showPage(doc, number, embed, files, hidden)
  }
}

void open()
