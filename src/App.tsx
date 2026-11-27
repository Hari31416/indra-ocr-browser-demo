import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dropzone } from '@/components/Dropzone'
import { MarkdownView } from '@/components/MarkdownView'
import { PageViewer } from '@/components/PageViewer'
import { Engine } from '@/lib/engine'
import { pageToJson } from '@/lib/json'
import { PROFILES, type Page, type Profile } from '@/lib/protocol'
import { openSource, rotateCcw } from '@/lib/render'
import { makeSamplePage } from '@/lib/sample'

type State =
  | { kind: 'idle' }
  | { kind: 'busy'; name: string; status: string; fraction: number | null; since: number }
  | { kind: 'done'; name: string; pages: Page[]; ms: number }
  | { kind: 'error'; name: string; message: string }

function ProgressBar({ fraction }: { fraction: number | null }) {
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuenow={fraction == null ? undefined : Math.round(fraction * 100)}
    >
      {fraction == null ? (
        <div className="h-full w-1/3 animate-[indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-foreground/70" />
      ) : (
        <div className="h-full rounded-full bg-foreground transition-[width] duration-300" style={{ width: `${fraction * 100}%` }} />
      )}
    </div>
  )
}

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 200)
    return () => clearInterval(t)
  }, [])
  return <>{((performance.now() - since) / 1000).toFixed(1)}s</>
}

const link = 'underline underline-offset-4 hover:text-foreground'

export default function App() {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [profile, setProfile] = useState<Profile>('standard')
  const [pageIdx, setPageIdx] = useState(0)
  const [view, setView] = useState<'rendered' | 'markdown' | 'json'>('rendered')
  const engine = useRef(new Engine())
  const job = useRef({ id: 0, name: '', bytes: undefined as Uint8Array | undefined })

  const start = useCallback(async (name: string, bytes: Uint8Array, p: Profile) => {
    const id = ++job.current.id
    job.current.name = name
    job.current.bytes = bytes
    const live = () => job.current.id === id
    const since = performance.now()
    const busy = (status: string, fraction: number | null) =>
      live() && setState({ kind: 'busy', name, status, fraction, since })
    busy('Opening the document…', null)

    const eng = engine.current
    eng.onProgress = (text, fraction) => busy(text, fraction)
    let source: Awaited<ReturnType<typeof openSource>> | undefined
    try {
      source = await openSource(bytes)
      await eng.init(p)
      if (!live()) return
      const t0 = performance.now()
      const pages: Page[] = []
      for (let i = 0; i < source.count; i++) {
        busy(`Reading page ${i + 1} of ${source.count}`, i / source.count)
        const r = await source.render(i)
        const raw = await eng.readPage(i, r.gray, r.w, r.h)
        if (!live()) return
        const turned = raw.rotation % 180 !== 0
        pages.push({
          ...raw,
          pageNum: i + 1,
          width: turned ? r.h : r.w,
          height: turned ? r.w : r.h,
          // `rotation` is how far the input was turned (counter-clockwise); boxes are on the upright page, so turn back
          image: await rotateCcw(r.preview, -raw.rotation),
        })
      }
      if (live()) {
        setPageIdx(0)
        setState({ kind: 'done', name, pages, ms: performance.now() - t0 })
      }
    } catch (err) {
      if (live()) setState({ kind: 'error', name, message: err instanceof Error ? err.message : String(err) })
    } finally {
      source?.close()
    }
  }, [])

  const onFile = async (f: File) => start(f.name, new Uint8Array(await f.arrayBuffer()), profile)
  const onSample = async () => start('sample-page.png', await makeSamplePage(), profile)
  const onProfile = (p: Profile) => {
    setProfile(p)
    if (job.current.bytes && state.kind !== 'idle') start(job.current.name, job.current.bytes, p)
  }
  const reset = () => {
    job.current.id++ // drop any in-flight result
    job.current.bytes = undefined
    engine.current.dispose() // stop a running page and free the runtime's memory
    setState({ kind: 'idle' })
  }

  const busy = state.kind === 'busy'
  const pages = state.kind === 'done' ? state.pages : undefined
  const pageCount = pages?.length ?? 0
  const page = pages?.[Math.min(pageIdx, pageCount - 1)]
  const json = useMemo(() => (page ? pageToJson(page) : ''), [page])

  useEffect(() => {
    if (pageCount < 2) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [role=combobox], [role=tab]')) return
      if (e.key === 'ArrowLeft') setPageIdx((i) => Math.max(0, i - 1))
      if (e.key === 'ArrowRight') setPageIdx((i) => Math.min(pageCount - 1, i + 1))
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [pageCount])

  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Indra OCR</h1>
        <p className="max-w-2xl text-muted-foreground">
          A 1M-parameter OCR pipeline from Datalab for text, tables, handwriting and LaTeX math in 80+ languages. It runs
          entirely in this tab: the real Python package executes in WebAssembly and your document is never uploaded.
        </p>
        <p className="flex gap-4 text-sm text-muted-foreground">
          <a className={link} href="https://huggingface.co/datalab-to/indra-ocr" target="_blank" rel="noreferrer">
            Model card
          </a>
          <a className={link} href="https://github.com/datalab-to/indra" target="_blank" rel="noreferrer">
            Indra on GitHub
          </a>
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">Models</span>
          <Select value={profile} onValueChange={(v) => onProfile(v as Profile)}>
            <SelectTrigger className="w-80" disabled={busy}>
              <SelectValue>{PROFILES[profile].label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PROFILES) as Profile[]).map((k) => (
                <SelectItem key={k} value={k}>
                  <div className="flex flex-col">
                    <span>{PROFILES[k].label}</span>
                    <span className="text-xs text-muted-foreground">{PROFILES[k].hint}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {state.kind !== 'idle' && (
          <Button variant="outline" onClick={reset}>
            New document
          </Button>
        )}
      </div>

      {state.kind === 'idle' && <Dropzone onFile={onFile} onSample={onSample} />}

      {state.kind === 'busy' && (
        <div className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-2xl border px-6 text-center">
          <p className="font-medium">{state.name}</p>
          <div className="w-full max-w-md">
            <ProgressBar fraction={state.fraction} />
          </div>
          <p className="text-sm text-muted-foreground">
            {state.status} · <Elapsed since={state.since} />
          </p>
          <p className="max-w-md text-xs text-muted-foreground">
            The Python runtime and models are downloaded once and kept in this browser. Everything runs on one thread:
            expect several seconds per page.
          </p>
        </div>
      )}

      {state.kind === 'error' && (
        <div className="rounded-2xl border border-destructive/40 p-6">
          <p className="font-medium">Could not read {state.name}</p>
          <p className="mt-1 break-words text-sm text-muted-foreground">{state.message}</p>
        </div>
      )}

      {pages && page && state.kind === 'done' && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium">{state.name}</p>
            <p className="text-sm text-muted-foreground">
              {pageCount} page{pageCount > 1 ? 's' : ''} · {(state.ms / 1000).toFixed(1)}s
            </p>
          </div>

          {pageCount > 1 && (
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" aria-label="Previous page" disabled={pageIdx === 0} onClick={() => setPageIdx(pageIdx - 1)}>
                <ChevronLeft />
              </Button>
              <span className="min-w-28 text-center text-sm tabular-nums">
                Page {page.pageNum} of {pageCount}
              </span>
              <Button variant="outline" size="icon" aria-label="Next page" disabled={pageIdx >= pageCount - 1} onClick={() => setPageIdx(pageIdx + 1)}>
                <ChevronRight />
              </Button>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <PageViewer page={page} />
            <Tabs value={view} onValueChange={(v) => setView(v as typeof view)} className="min-w-0">
              <div className="flex items-center justify-between">
                <TabsList>
                  <TabsTrigger value="rendered">Rendered</TabsTrigger>
                  <TabsTrigger value="markdown">Markdown</TabsTrigger>
                  <TabsTrigger value="json">JSON</TabsTrigger>
                </TabsList>
                <Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(view === 'json' ? json : page.markdown)}>
                  {view === 'json' ? 'Copy JSON' : 'Copy markdown'}
                </Button>
              </div>
              <TabsContent value="rendered" className="mt-3 max-h-[75vh] overflow-auto rounded-lg border p-4">
                <MarkdownView>{page.markdown}</MarkdownView>
              </TabsContent>
              <TabsContent value="markdown" className="mt-3">
                <pre className="max-h-[75vh] overflow-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs whitespace-pre-wrap">
                  {page.markdown || 'No text found on this page.'}
                </pre>
              </TabsContent>
              <TabsContent value="json" className="mt-3">
                <pre className="max-h-[75vh] overflow-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs">{json}</pre>
              </TabsContent>
            </Tabs>
          </div>
        </section>
      )}

      <footer className="mt-auto pt-6 text-xs text-muted-foreground">
        Indra OCR code is Apache-2.0. The model weights are © Datalab under the Datalab OpenRAIL-M license (free for
        research, personal use and qualifying startups; see the model card) and are fetched from Hugging Face, not
        redistributed here.
      </footer>
    </div>
  )
}
