import type { FromWorker, Profile, RawPage, ToWorker } from './protocol'

/** Main-thread handle on the OCR worker: one request at a time, as the worker is single-threaded. */
export class Engine {
  private worker?: Worker
  private profile?: Profile
  private ready = false
  private pending?: { resolve: (v: never) => void; reject: (e: Error) => void }
  onProgress: (text: string, fraction: number | null) => void = () => {}

  private spawn() {
    const w = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === 'progress') return this.onProgress(m.text, m.fraction)
      const p = this.pending
      this.pending = undefined
      if (m.type === 'error') p?.reject(new Error(m.message))
      else p?.resolve((m.type === 'page' ? m.result : undefined) as never)
    }
    w.onerror = (e) => {
      const p = this.pending
      this.pending = undefined
      p?.reject(new Error(e.message || 'The OCR worker crashed'))
    }
    this.worker = w
  }

  private send<T>(msg: ToWorker, transfer: Transferable[] = []) {
    return new Promise<T>((resolve, reject) => {
      this.pending = { resolve: resolve as (v: never) => void, reject }
      this.worker!.postMessage(msg, transfer)
    })
  }

  /** Starts the runtime and loads the models (a no-op when this model set is already loaded). */
  async init(profile: Profile) {
    if (this.worker && this.ready && this.profile === profile) return
    this.dispose()
    this.spawn()
    this.profile = profile
    try {
      await this.send<void>({ type: 'init', profile })
      this.ready = true
    } catch (err) {
      this.dispose()
      throw err
    }
  }

  readPage(index: number, gray: Uint8Array, w: number, h: number) {
    return this.send<RawPage>({ type: 'page', index, buf: gray.buffer as ArrayBuffer, w, h }, [gray.buffer as ArrayBuffer])
  }

  /** Stops any running work and frees the runtime's memory; `init` starts a fresh one. */
  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    this.ready = false
    this.pending?.reject(new Error('cancelled'))
    this.pending = undefined
  }
}
