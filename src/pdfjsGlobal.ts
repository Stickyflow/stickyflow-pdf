import * as pdfjs from 'pdfjs-dist'

// The viewer components of pdf.js find the library on the global object, so it is put there before they load.
;(globalThis as { pdfjsLib?: unknown }).pdfjsLib = pdfjs
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href

export { pdfjs }
