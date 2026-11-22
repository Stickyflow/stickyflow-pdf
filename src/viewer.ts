import { pdfjs } from './pdfjsGlobal'
import 'pdfjs-dist/web/pdf_viewer.css'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { EventBus, FindState, PDFFindController, PDFLinkService, PDFViewer, SpreadMode } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { EMBED_NAME, HINT_LAYER, type EmbeddedFigure, type StickyflowEmbed } from './embed'
import { mountFigure } from './figure'
import { placeIcons } from './icons'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const container = $<HTMLDivElement>('viewerContainer')
const eventBus = new EventBus()
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2 })
const findController = new PDFFindController({ eventBus, linkService })
const viewer = new PDFViewer({ container, viewer: $<HTMLDivElement>('viewer'), eventBus, linkService, findController, textLayerMode: 1 })
linkService.setViewer(viewer)
placeIcons(document)

type Attachments = Record<string, { filename: string; content: Uint8Array }> | null

function fileUrl(): string | null {
  return new URLSearchParams(location.search).get('file')
}

function fileName(url: string): string {
  return decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'document.pdf')
}

// Every attachment as a URL of its own, so that a figure can load the files it names.
function attachmentUrls(attachments: Attachments): Map<string, string> {
  return new Map(Object.values(attachments ?? {}).map((item) => [item.filename, URL.createObjectURL(new Blob([item.content]))]))
}

function readEmbed(attachments: Attachments): StickyflowEmbed | null {
  const file = attachments && Object.values(attachments).find((item) => item.filename === EMBED_NAME)
  if (!file) return null
  try {
    const embed = JSON.parse(new TextDecoder().decode(file.content)) as StickyflowEmbed
    return embed.version === 1 ? embed : null
  } catch {
    return null
  }
}

// A figure keeps its drawing while pdf.js renders its page again, for a zoom or after the page was out of view; only its place is set anew.
interface LiveFigure {
  figure: EmbeddedFigure
  host: HTMLElement
  mounted: boolean
}

function placeFigures(figures: LiveFigure[], files: Map<string, string>, pageNumber: number): void {
  const page = viewer.getPageView(pageNumber - 1)
  if (!page?.div) return
  const { viewport } = page
  for (const live of figures) {
    if (live.figure.page !== pageNumber - 1) continue
    const [x, y, w, h] = live.figure.rect
    const [left, top, right, bottom] = viewport.convertToViewportRectangle([x, y + h, x + w, y])
    live.host.style.left = `${(Math.min(left, right) / viewport.width) * 100}%`
    live.host.style.top = `${(Math.min(top, bottom) / viewport.height) * 100}%`
    live.host.style.width = `${(Math.abs(right - left) / viewport.width) * 100}%`
    live.host.style.height = `${(Math.abs(bottom - top) / viewport.height) * 100}%`
    if (live.host.parentElement !== page.div) page.div.append(live.host)
    if (!live.mounted) {
      live.mounted = true
      mountFigure(live.host, live.figure, files)
    }
  }
}

function showMessage(html: string): void {
  container.innerHTML = `<p class="message">${html}</p>`
}

// A PDF starts with its mark within its first bytes; a page that a site gives in its place does not.
function isPdf(bytes: ArrayBuffer): boolean {
  return new TextDecoder('latin1').decode(bytes.slice(0, 1024)).includes('%PDF-')
}

// The way out when a file cannot be shown here: the viewer the browser brings.
function builtinLink(url: string): string {
  const address = `${url}#builtin`.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return `<a href="${address}">Open it in the viewer of the browser</a>.`
}

// The pages as small pictures, drawn when they come into view in the sidebar.
function buildThumbnails(doc: PDFDocumentProxy, hidden: Promise<unknown>): void {
  const list = $('thumbnails')
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        const button = entry.target as HTMLButtonElement
        void doc.getPage(Number(button.dataset.page)).then(async (page) => {
          const base = page.getViewport({ scale: 1, rotation: viewer.pagesRotation })
          const viewport = page.getViewport({ scale: (150 * 2) / base.width, rotation: viewer.pagesRotation })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(viewport.width)
          canvas.height = Math.floor(viewport.height)
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport, optionalContentConfigPromise: hidden as never }).promise
          button.querySelector('.thumb-page')?.replaceChildren(canvas)
        })
      }
    },
    { root: list, rootMargin: '200px' },
  )
  void doc.getPage(1).then((first) => {
    const { width, height } = first.getViewport({ scale: 1 })
    for (let number = 1; number <= doc.numPages; number++) {
      const button = document.createElement('button')
      button.className = 'thumb'
      button.dataset.page = String(number)
      button.innerHTML = `<span class="thumb-page" style="aspect-ratio:${width} / ${height}"></span><span class="thumb-number">${number}</span>`
      button.addEventListener('click', () => (viewer.currentPageNumber = number))
      list.append(button)
      observer.observe(button)
    }
    markThumbnail(viewer.currentPageNumber)
  })
}

function markThumbnail(number: number): void {
  for (const thumb of $('thumbnails').querySelectorAll<HTMLElement>('.thumb')) {
    const current = Number(thumb.dataset.page) === number
    thumb.classList.toggle('is-current', current)
    if (current && !$('sidebar').hidden) thumb.scrollIntoView({ block: 'nearest' })
  }
}

type OutlineItem = { title: string; dest: unknown; url?: string | null; items: OutlineItem[] }

function buildOutline(items: OutlineItem[], into: HTMLElement): void {
  const list = document.createElement('ul')
  for (const item of items) {
    const entry = document.createElement('li')
    const link = document.createElement('button')
    link.className = 'outline-item'
    link.textContent = item.title
    link.addEventListener('click', () => {
      if (item.url) window.open(item.url, '_blank', 'noopener')
      else if (item.dest) void linkService.goToDestination(item.dest as never)
    })
    entry.append(link)
    if (item.items.length > 0) buildOutline(item.items, entry)
    list.append(entry)
  }
  into.append(list)
}

function buildFigureList(embed: StickyflowEmbed): void {
  const list = $('figures')
  embed.figures.forEach((figure, index) => {
    const button = document.createElement('button')
    button.className = 'outline-item'
    const kind = /^\s*Scene\s+\w+\s*\{/m.test(figure.sfl) ? '3D scene' : /<->/.test(figure.sfl) ? 'with controls' : 'live drawing'
    button.innerHTML = `<strong>Figure ${index + 1}</strong><span>Page ${figure.page + 1}, ${kind}</span>`
    const [x, y, , h] = figure.rect
    button.addEventListener('click', () =>
      viewer.scrollPageIntoView({ pageNumber: figure.page + 1, destArray: [null, { name: 'XYZ' }, x - 20, y + h + 30, null] }),
    )
    list.append(button)
  })
}

function showSidebarView(view: string): void {
  for (const tab of document.querySelectorAll<HTMLElement>('.tab')) tab.classList.toggle('is-active', tab.dataset.view === view)
  for (const name of ['thumbnails', 'outline', 'figures']) $(name).hidden = name !== view
}

function toggleSidebar(open = $('sidebar').hidden): void {
  $('sidebar').hidden = !open
  document.body.classList.toggle('sidebar-open', open)
  $('sidebarToggle').classList.toggle('is-on', open)
  if (open) markThumbnail(viewer.currentPageNumber)
}

// Find
function find(type: '' | 'again', previous = false): void {
  eventBus.dispatch('find', {
    source: null,
    type,
    query: $<HTMLInputElement>('findInput').value,
    caseSensitive: $<HTMLInputElement>('findCase').checked,
    entireWord: $<HTMLInputElement>('findWords').checked,
    highlightAll: $<HTMLInputElement>('findAll').checked,
    findPrevious: previous,
    matchDiacritics: false,
  })
}

function toggleFind(open = $('findbar').hidden): void {
  $('findbar').hidden = !open
  $('findToggle').classList.toggle('is-on', open)
  if (open) {
    $<HTMLInputElement>('findInput').select()
  } else {
    eventBus.dispatch('findbarclose', { source: null })
    container.focus()
  }
}

function showFindResult(current: number, total: number, state?: number): void {
  const result = $('findResult')
  const query = $<HTMLInputElement>('findInput').value
  result.classList.toggle('is-missing', state === FindState.NOT_FOUND)
  result.textContent = !query ? '' : state === FindState.NOT_FOUND || total === 0 ? 'No matches' : `${current} of ${total}`
}

// Zoom
const PRESETS = new Set(['auto', 'page-actual', 'page-fit', 'page-width'])

function showScale(scale: number, presetValue?: string): void {
  const select = $<HTMLSelectElement>('scale')
  const custom = $<HTMLOptionElement>('customScale')
  const value = presetValue && PRESETS.has(presetValue) ? presetValue : String(Math.round(scale * 100) / 100)
  const option = [...select.options].find((item) => item.value === value && item !== custom)
  custom.hidden = !!option
  if (option) {
    select.value = value
  } else {
    custom.textContent = `${Math.round(scale * 100)}%`
    select.value = 'custom'
  }
}

// Print and download use the PDF as it is: the pictures of the figures, and the note to open it with the extension.
let original: Blob | null = null
let name = 'document.pdf'

function download(): void {
  if (!original) return
  const link = document.createElement('a')
  link.href = URL.createObjectURL(original)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

function print(): void {
  if (!original) return
  const frame = document.createElement('iframe')
  frame.className = 'print-frame'
  frame.src = URL.createObjectURL(original)
  frame.addEventListener('load', () => {
    try {
      frame.contentWindow?.focus()
      frame.contentWindow?.print()
    } catch {
      window.open(frame.src, '_blank')
    }
  })
  document.body.append(frame)
  setTimeout(() => frame.remove(), 60_000)
}

function wire(): void {
  $('sidebarToggle').addEventListener('click', () => toggleSidebar())
  for (const tab of document.querySelectorAll<HTMLElement>('.tab')) tab.addEventListener('click', () => showSidebarView(tab.dataset.view!))
  $('previous').addEventListener('click', () => viewer.previousPage())
  $('next').addEventListener('click', () => viewer.nextPage())
  const pageInput = $<HTMLInputElement>('pageNumber')
  pageInput.addEventListener('change', () => {
    const number = Number.parseInt(pageInput.value, 10)
    if (number >= 1 && number <= viewer.pagesCount) viewer.currentPageNumber = number
    else pageInput.value = String(viewer.currentPageNumber)
  })
  pageInput.addEventListener('focus', () => pageInput.select())
  $('zoomIn').addEventListener('click', () => viewer.increaseScale())
  $('zoomOut').addEventListener('click', () => viewer.decreaseScale())
  $<HTMLSelectElement>('scale').addEventListener('change', (event) => {
    const value = (event.target as HTMLSelectElement).value
    if (value !== 'custom') viewer.currentScaleValue = value
  })
  $('rotate').addEventListener('click', () => {
    viewer.pagesRotation = (viewer.pagesRotation + 90) % 360
  })
  $('spread').addEventListener('click', () => {
    viewer.spreadMode = viewer.spreadMode === SpreadMode.NONE ? SpreadMode.ODD : SpreadMode.NONE
    $('spread').classList.toggle('is-on', viewer.spreadMode !== SpreadMode.NONE)
  })
  $('print').addEventListener('click', print)
  $('download').addEventListener('click', download)

  $('findToggle').addEventListener('click', () => toggleFind())
  $('findInput').addEventListener('input', () => find(''))
  $('findInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') find('again', event.shiftKey)
    if (event.key === 'Escape') toggleFind(false)
  })
  $('findNext').addEventListener('click', () => find('again'))
  $('findPrevious').addEventListener('click', () => find('again', true))
  for (const id of ['findCase', 'findWords', 'findAll']) $(id).addEventListener('change', () => find(''))

  eventBus.on('pagesinit', () => {
    viewer.currentScaleValue = 'auto'
    $('pageCount').textContent = `/ ${viewer.pagesCount}`
  })
  // The pages are drawn for the size and the state the window has. A tab that was opened in the back, or a window that
  // changed its size, has them worked out again when it is seen.
  const drawAgain = () => {
    if (document.visibilityState !== 'visible' || !viewer.pagesCount) return
    const preset = viewer.currentScaleValue
    if (preset === 'auto' || preset === 'page-fit' || preset === 'page-width') viewer.currentScaleValue = preset
    viewer.update()
  }
  window.addEventListener('resize', drawAgain)
  window.addEventListener('pageshow', drawAgain)
  document.addEventListener('visibilitychange', drawAgain)
  eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => {
    pageInput.value = String(pageNumber)
    ;($('previous') as HTMLButtonElement).disabled = pageNumber <= 1
    ;($('next') as HTMLButtonElement).disabled = pageNumber >= viewer.pagesCount
    markThumbnail(pageNumber)
  })
  eventBus.on('scalechanging', ({ scale, presetValue }: { scale: number; presetValue?: string }) => showScale(scale, presetValue))
  eventBus.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: { current: number; total: number } }) =>
    showFindResult(matchesCount.current, matchesCount.total),
  )
  eventBus.on('updatefindcontrolstate', ({ state, matchesCount }: { state: number; matchesCount: { current: number; total: number } }) =>
    showFindResult(matchesCount.current, matchesCount.total, state),
  )

  window.addEventListener('keydown', (event) => {
    const command = event.ctrlKey || event.metaKey
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement
    if (command && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      toggleFind(true)
    } else if (command && event.key.toLowerCase() === 'p') {
      event.preventDefault()
      print()
    } else if (command && event.key.toLowerCase() === 's') {
      event.preventDefault()
      download()
    } else if (command && (event.key === '+' || event.key === '=')) {
      event.preventDefault()
      viewer.increaseScale()
    } else if (command && event.key === '-') {
      event.preventDefault()
      viewer.decreaseScale()
    } else if (command && event.key === '0') {
      event.preventDefault()
      viewer.currentScaleValue = 'auto'
    } else if (event.key === 'Escape' && !$('findbar').hidden) {
      toggleFind(false)
    } else if (!typing && !command && event.key === 'Home') {
      viewer.currentPageNumber = 1
    } else if (!typing && !command && event.key === 'End') {
      viewer.currentPageNumber = viewer.pagesCount
    }
  })
  container.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      // A 3D scene zooms itself with the same gesture; the page stays as it is.
      if ((event.target as Element | null)?.closest?.('.figure.is-scene')) return
      if (event.deltaY === 0) return
      if (event.deltaY < 0) viewer.increaseScale()
      else viewer.decreaseScale()
    },
    { passive: false },
  )
}

async function open(): Promise<void> {
  wire()
  const url = fileUrl()
  if (!url) {
    showMessage('Open a PDF to see it here.')
    return
  }
  name = fileName(url)
  $('name').textContent = name
  document.title = name
  $<HTMLAnchorElement>('builtin').href = `${url}#builtin`
  // The extension leaves this address to the browser, also when it is known as a PDF only by what the server says.
  document.addEventListener('click', (event) => {
    if ((event.target as Element | null)?.closest?.('a[href$="#builtin"]')) void chrome.runtime.sendMessage({ builtin: url })
  })
  // A large file or a slow server takes a while, and until then the page is empty: say that it is on its way.
  $('note').textContent = 'Loading …'
  let bytes: ArrayBuffer
  try {
    // With the cookies of the site, as the browser itself would ask: many sites give a PDF only to who is signed in or was let through.
    const response = await fetch(url, { credentials: 'include' })
    bytes = await response.arrayBuffer()
    if (!response.ok || !isPdf(bytes)) {
      $('note').textContent = ''
      showMessage(`This address did not give a PDF${response.ok ? '' : ` (the site answered ${response.status})`}. ${builtinLink(url)}`)
      return
    }
  } catch {
    $('note').textContent = ''
    showMessage(
      url.startsWith('file:')
        ? 'To open PDFs from this computer, turn on “Allow access to file URLs” for this extension in chrome://extensions.'
        : `This PDF could not be loaded. ${builtinLink(url)}`,
    )
    return
  }
  original = new Blob([bytes], { type: 'application/pdf' })
  let doc: PDFDocumentProxy
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise
  } catch {
    $('note').textContent = ''
    showMessage(`This PDF could not be read. ${builtinLink(url)}`)
    return
  }
  const attachments = (await doc.getAttachments()) as Attachments
  const embed = readEmbed(attachments)
  const files = attachmentUrls(attachments)

  // The note to install the extension is not needed here.
  const config = await doc.getOptionalContentConfig()
  for (const [id, group] of Object.entries(config.getGroups() ?? {})) {
    if ((group as { name?: string }).name === HINT_LAYER) config.setVisibility(id, false)
  }
  const hidden = Promise.resolve(config)

  const figures: LiveFigure[] = (embed?.figures ?? []).map((figure) => {
    const host = document.createElement('div')
    host.className = 'figure'
    return { figure, host, mounted: false }
  })
  const place = ({ pageNumber }: { pageNumber: number }) => placeFigures(figures, files, pageNumber)
  eventBus.on('pagerender', place)
  eventBus.on('pagerendered', place)
  eventBus.on('rotationchanging', () => {
    for (let number = 1; number <= viewer.pagesCount; number++) placeFigures(figures, files, number)
  })

  // pdf.js takes its own copy of the layers when the pages are set up, so the hidden note is given to it after that.
  eventBus.on('pagesinit', () => {
    viewer.optionalContentConfigPromise = hidden as never
  })
  viewer.setDocument(doc)
  linkService.setDocument(doc, null)

  const count = figures.length
  $('note').textContent = count ? `${count} interactive figure${count === 1 ? '' : 's'}` : ''
  const meta = await doc.getMetadata().catch(() => null)
  const title = (meta?.info as { Title?: string } | undefined)?.Title
  if (title) document.title = title

  buildThumbnails(doc, hidden)
  const outline = (await doc.getOutline()) as OutlineItem[] | null
  if (outline?.length) {
    buildOutline(outline, $('outline'))
    ;(document.querySelector('[data-view="outline"]') as HTMLElement).hidden = false
  }
  if (embed?.figures.length) {
    buildFigureList(embed)
    ;(document.querySelector('[data-view="figures"]') as HTMLElement).hidden = false
  }
  container.tabIndex = 0
  container.focus()
}

void open()
