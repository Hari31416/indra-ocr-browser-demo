import manifest from './manifest.json'

// ---- model sets -------------------------------------------------------------
// Every model beyond det/rec/order is optional: Indra checks which files exist and uses what it finds.
const QUICK = ['det.onnx', 'rec.onnx', 'order.onnx', 'orient.onnx', 'rotcls.onnx', 'meta.json']
const TABLES = ['tsr_rel.onnx', 'tsr_split.onnx', 'tsr_refine.onnx', 'table_verify.json', 'lm.npz']
const MATH = [
  'mathcls.onnx',
  'math_enc.onnx',
  'math_dec_init.onnx',
  'math_dec_step_kv.onnx',
  'math_meta.json',
  'math_accept.json',
  'math_gate.json',
  'math_span_img.onnx',
  'math_span_img.json',
]
const SCRIPTS = [
  'script.onnx',
  'rec_cjk.onnx',
  'rec_rtl.onnx',
  'rec_world.onnx',
  'lm_cjk.npz',
  'lm_world.npz',
  'rec_hw.onnx',
  'hw.onnx',
]

export type Profile = 'quick' | 'standard' | 'full'

const mb = (files: string[]) =>
  Math.round(files.reduce((n, f) => n + (manifest as Record<string, { size: number }>)[f].size, 0) / 1e6)

export const PROFILES: Record<Profile, { files: string[]; math: boolean; label: string; hint: string }> = {
  quick: {
    files: QUICK,
    math: false,
    label: `Latin text · ${mb(QUICK)} MB`,
    hint: 'Line detection, Latin OCR, layout and reading order',
  },
  standard: {
    files: [...QUICK, ...TABLES, ...MATH],
    math: true,
    label: `Text, tables and math · ${mb([...QUICK, ...TABLES, ...MATH])} MB`,
    hint: 'Adds learned table structure and LaTeX math recognition',
  },
  full: {
    files: [...QUICK, ...TABLES, ...MATH, ...SCRIPTS],
    math: true,
    label: `Everything · ${mb([...QUICK, ...TABLES, ...MATH, ...SCRIPTS])} MB`,
    hint: 'Adds CJK, Arabic/Hebrew and 80+ other scripts, plus handwriting',
  },
}

// ---- results ----------------------------------------------------------------
type Box = [number, number, number, number] // x0, y0, x1, y1 in page pixels

export interface Line {
  box: Box
  text: string
  conf: number
}

export interface Block {
  label: string
  bbox: Box
  text: string
}

/** What the Python side returns for one page (boxes are on the upright page). */
export interface RawPage {
  markdown: string
  source: string
  rotation: number
  skew: number
  vertical: boolean
  timings: Record<string, number>
  lines: Line[]
  blocks: Block[]
}

export interface Page extends RawPage {
  pageNum: number
  /** size of the upright page image the boxes refer to, in pixels */
  width: number
  height: number
  image: Blob
}

// ---- worker messages --------------------------------------------------------
export type ToWorker =
  | { type: 'init'; profile: Profile }
  | { type: 'page'; index: number; buf: ArrayBuffer; w: number; h: number }

export type FromWorker =
  /** `fraction` is 0..1, or null when the amount of work is unknown */
  | { type: 'progress'; text: string; fraction: number | null }
  | { type: 'ready' }
  | { type: 'page'; index: number; result: RawPage }
  | { type: 'error'; message: string }
