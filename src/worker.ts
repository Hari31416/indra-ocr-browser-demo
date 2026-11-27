/// <reference lib="webworker" />
// Runs the unmodified Indra OCR Python package in Pyodide. Python calls ONNX Runtime synchronously; the
// `onnxruntime` module it sees is a shim (python/ortshim.py) that hands each call to ONNX Runtime Web.
import { loadPyodide, type PyodideInterface } from 'pyodide'
import * as ort from 'onnxruntime-web/wasm'
import manifest from './lib/manifest.json'
import { PROFILES, type FromWorker, type Profile, type RawPage, type ToWorker } from './lib/protocol'

const post = (msg: FromWorker) => self.postMessage(msg)
const sources = import.meta.glob('../python/**/*.py', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

const HF = 'https://huggingface.co/datalab-to/indra-ocr/resolve/v1.2.0/'
const CACHE = 'indra-ocr-1.2.0-models'
const files = manifest as Record<string, { size: number; sha256: string }>

// ---- models: Cache API (persistent), sha256-verified ---------------------------
async function sha256(buf: Uint8Array) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf as BufferSource))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function fetchModel(name: string, onBytes: (n: number) => void, onFetch: () => void): Promise<{ data: Uint8Array }> {
  const want = files[name]
  const cache = await caches.open(CACHE)
  const hit = await cache.match(HF + name)
  if (hit) {
    const data = new Uint8Array(await hit.arrayBuffer())
    if (data.length === want.size && (await sha256(data)) === want.sha256) {
      onBytes(data.length)
      return { data }
    }
    await cache.delete(HF + name) // damaged entry: fetch again
  }
  onFetch() // not in the cache: this is a real download
  const res = await fetch(HF + name)
  if (!res.ok || !res.body) throw new Error(`Could not download ${name} (HTTP ${res.status})`)
  const data = new Uint8Array(want.size)
  let n = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (n + value.length > want.size) throw new Error(`${name} is larger than expected`)
    data.set(value, n)
    n += value.length
    onBytes(value.length)
  }
  if (n !== want.size || (await sha256(data)) !== want.sha256) throw new Error(`${name} failed its integrity check`)
  await cache.put(HF + name, new Response(data, { headers: { 'content-type': 'application/octet-stream' } }))
  return { data }
}

async function fetchModels(profile: Profile) {
  const names = PROFILES[profile].files
  const total = names.reduce((s, n) => s + files[n].size, 0)
  let loaded = 0
  let anyFresh = false
  const out = new Map<string, Uint8Array>()
  const queue = [...names]
  const report = () =>
    post({
      type: 'progress',
      text: anyFresh
        ? `Downloading models (first run only) · ${(loaded / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB`
        : 'Loading models from the browser cache…',
      fraction: Math.min(loaded / total, 0.99),
    })
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        const { data } = await fetchModel(
          name,
          (n) => {
            loaded += n
            report()
          },
          () => (anyFresh = true),
        )
        out.set(name, data)
      }
    }),
  )
  return out
}

// ---- runtime ------------------------------------------------------------------
let py: PyodideInterface | undefined
const modelBytes = new Map<string, Uint8Array>()
const sessions: ort.InferenceSession[] = []
const names: string[] = []

const ARR = {
  float32: Float32Array,
  int64: BigInt64Array,
  int32: Int32Array,
  bool: Uint8Array,
  uint8: Uint8Array,
  int8: Int8Array,
  float64: Float64Array,
} as const
type Dtype = keyof typeof ARR

/** ONNX Runtime Web doesn't expose a model's custom metadata, so read `metadata_props` (ModelProto field 14) directly. */
function onnxMetadata(b: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  const dec = new TextDecoder()
  let i = 0
  const varint = () => {
    let r = 0
    for (let shift = 0; ; shift += 7) {
      const c = b[i++]
      r += (c & 0x7f) * 2 ** shift
      if (!(c & 0x80)) return r
    }
  }
  while (i < b.length) {
    const tag = varint()
    const wire = tag & 7
    if (wire === 0) varint()
    else if (wire === 1) i += 8
    else if (wire === 5) i += 4
    else if (wire === 2) {
      const len = varint()
      if (tag >>> 3 === 14) {
        // StringStringEntryProto { key = 1; value = 2 }
        const e = b.subarray(i, i + len)
        let j = 0
        const f: Record<number, string> = {}
        while (j < e.length) {
          const t = e[j++]
          let l = 0
          for (let shift = 0; ; shift += 7) {
            const c = e[j++]
            l += (c & 0x7f) * 2 ** shift
            if (!(c & 0x80)) break
          }
          f[t >> 3] = dec.decode(e.subarray(j, j + l))
          j += l
        }
        if (f[1] !== undefined) out[f[1]] = f[2] ?? ''
      }
      i += len
    } else break
  }
  return out
}

// the object python/ortshim.py talks to
;(globalThis as unknown as Record<string, unknown>).__ortBridge = {
  async create(name: string) {
    const bytes = modelBytes.get(name)
    if (!bytes) throw new Error(`model file not loaded: ${name}`)
    const s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
    sessions.push(s)
    names.push(name)
    const meta = (s.inputMetadata ?? []) as readonly { name: string; shape?: readonly (number | string)[] }[]
    return {
      id: sessions.length - 1,
      inputs: s.inputNames.map((n) => ({
        name: n,
        type: '',
        shape: (meta.find((m) => m.name === n)?.shape ?? []).map((d) => (typeof d === 'number' ? d : -1)),
      })),
      outputs: s.outputNames,
      metadata: onnxMetadata(bytes),
    }
  },
  async run(id: number, outputNames: string[] | null, feed: { name: string; type: Dtype; dims: number[]; bytes: Uint8Array }[]) {
    const s = sessions[id]
    const inputs: Record<string, ort.Tensor> = {}
    for (const { name, type, dims, bytes } of feed) {
      const data = new ARR[type](bytes.slice().buffer)
      inputs[name] = new ort.Tensor(type, data as never, dims)
    }
    const out = outputNames ? await s.run(inputs, outputNames) : await s.run(inputs)
    return (outputNames ?? s.outputNames).map((n) => {
      const t = out[n]
      const d = t.data as ArrayBufferView
      return { type: t.type, dims: Array.from(t.dims), bytes: new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() }
    })
  },
}

async function init(profile: Profile) {
  post({ type: 'progress', text: 'Starting the Python runtime…', fraction: null })
  ort.env.wasm.numThreads = 1 // multi-threading needs cross-origin isolation, which static hosting can't set
  ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${__ORT_VERSION__}/dist/`
  const pyodide = await loadPyodide({ indexURL: `https://cdn.jsdelivr.net/pyodide/v${__PYODIDE_VERSION__}/full/` })
  post({ type: 'progress', text: 'Loading numpy and OpenCV…', fraction: null })
  await pyodide.loadPackage(['numpy', 'opencv-python'])
  // only true inside a suspendable call, hence runPythonAsync, and only on engines with JSPI
  const canSuspend = await pyodide.runPythonAsync('from pyodide.ffi import can_run_sync; can_run_sync()')
  if (!canSuspend)
    throw new Error(
      'This browser lacks WebAssembly JSPI (stack switching), which this demo needs to call ONNX Runtime from Python. Use a recent Chrome or Edge.',
    )

  for (const [path, code] of Object.entries(sources)) {
    const dest = '/home/pyodide/' + path.replace('../python/', '')
    pyodide.FS.mkdirTree(dest.slice(0, dest.lastIndexOf('/')))
    pyodide.FS.writeFile(dest, code)
  }
  pyodide.runPython("import sys; sys.path.insert(0, '/home/pyodide')")

  const downloaded = await fetchModels(profile)
  post({ type: 'progress', text: 'Preparing models…', fraction: null })
  pyodide.FS.mkdirTree('/models')
  for (const [name, data] of downloaded) {
    if (name.endsWith('.onnx')) {
      modelBytes.set(name, data) // ONNX Runtime Web reads these straight from JS memory
      pyodide.FS.writeFile('/models/' + name, new Uint8Array(0)) // python only checks that the file exists
    } else pyodide.FS.writeFile('/models/' + name, data)
  }

  py = pyodide
  await pyodide.runPythonAsync(`import browser_host; browser_host.init(${PROFILES[profile].math ? 'True' : 'False'})`)
  modelBytes.clear() // every session is built now; free the copies
}

async function readPage(index: number, buf: ArrayBuffer, w: number, h: number) {
  if (!py) throw new Error('not initialised')
  py.globals.set('page_buf', new Uint8Array(buf))
  const json = (await py.runPythonAsync(`browser_host.read_page(page_buf, ${h}, ${w})`)) as string
  post({ type: 'page', index, result: JSON.parse(json) as RawPage })
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  const job = m.type === 'init' ? init(m.profile).then(() => post({ type: 'ready' })) : readPage(m.index, m.buf, m.w, m.h)
  job.catch((err) => {
    console.error(err)
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  })
}
