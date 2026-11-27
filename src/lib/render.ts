import * as pdfjs from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker

const PDF_DPI = 200 // what Indra renders PDFs at
const MAX_PIXELS = 20e6 // keep one page's pixels (and its copies) comfortably inside browser memory

export interface Rendered {
  /** 8-bit grayscale, row-major: what Indra's pipeline takes */
  gray: Uint8Array
  w: number
  h: number
  /** colour image for display */
  preview: Blob
}

export interface Source {
  count: number
  render(index: number): Promise<Rendered>
  close(): void
}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 // %PDF

function fromCanvas(canvas: HTMLCanvasElement): Promise<Rendered> {
  const { width: w, height: h } = canvas
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
  const gray = new Uint8Array(w * h)
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000
  return new Promise((resolve, reject) =>
    canvas.toBlob((preview) => (preview ? resolve({ gray, w, h, preview }) : reject(new Error('Could not encode the page'))), 'image/jpeg', 0.85),
  )
}

function newCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff' // transparent pages/images read as white paper
  ctx.fillRect(0, 0, c.width, c.height)
  return c
}

export async function openSource(bytes: Uint8Array): Promise<Source> {
  if (isPdf(bytes)) {
    const task = pdfjs.getDocument({ data: bytes.slice() })
    let doc: pdfjs.PDFDocumentProxy
    try {
      doc = await task.promise
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(/password/i.test(msg) ? 'This PDF is password-protected.' : `Could not open the PDF (${msg})`)
    }
    return {
      count: doc.numPages,
      async render(i) {
        const page = await doc.getPage(i + 1)
        const base = page.getViewport({ scale: 1 })
        const scale = Math.min(PDF_DPI / 72, Math.sqrt(MAX_PIXELS / (base.width * base.height)))
        const viewport = page.getViewport({ scale })
        const canvas = newCanvas(viewport.width, viewport.height)
        await page.render({ canvas, viewport }).promise
        page.cleanup()
        return fromCanvas(canvas)
      },
      close: () => void task.destroy(),
    }
  }

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([bytes.slice()]))
  } catch {
    throw new Error('Not a PDF or an image this browser can decode (PNG, JPEG, WebP, GIF, BMP).')
  }
  return {
    count: 1,
    async render() {
      const k = Math.min(1, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)))
      const canvas = newCanvas(bitmap.width * k, bitmap.height * k)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return fromCanvas(canvas)
    },
    close: () => bitmap.close(),
  }
}

/** Turns an image counter-clockwise by a multiple of 90°, to match the upright page Indra read. */
export async function rotateCcw(blob: Blob, degrees: number): Promise<Blob> {
  const turns = ((Math.round(degrees / 90) % 4) + 4) % 4
  if (turns === 0) return blob
  const bmp = await createImageBitmap(blob)
  const swap = turns % 2 === 1
  const c = document.createElement('canvas')
  c.width = swap ? bmp.height : bmp.width
  c.height = swap ? bmp.width : bmp.height
  const ctx = c.getContext('2d')!
  ctx.translate(c.width / 2, c.height / 2)
  ctx.rotate((-turns * Math.PI) / 2)
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2)
  bmp.close()
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('rotate failed'))), 'image/jpeg', 0.85))
}
