# Indra OCR browser demo

Try [`datalab-to/indra-ocr`](https://huggingface.co/datalab-to/indra-ocr), a 1M-parameter CPU OCR pipeline for text,
tables, handwriting and LaTeX math in 80+ languages, entirely in the browser. Drop in a PDF or an image and get Markdown
(with rendered math and tables) and JSON back, with the detected lines and layout blocks drawn over the page.

Nothing is uploaded. The models are fetched once from Hugging Face (sha256-verified, then kept in the browser's Cache
API) and everything runs in a Web Worker.

## How it works

There is no JavaScript port of Indra. The demo runs the **real, unmodified Python package** in the browser:

- [Pyodide](https://pyodide.org) provides Python, numpy and OpenCV in WebAssembly.
- [`python/indra_ocr/`](python/indra_ocr) is the upstream package (see [`python/PATCHES.md`](python/PATCHES.md): one
  one-line change).
- Indra calls ONNX Runtime synchronously, but in the browser ONNX Runtime is the async
  [`onnxruntime-web`](https://www.npmjs.com/package/onnxruntime-web). [`python/ortshim.py`](python/ortshim.py) is a
  small stand-in for the `onnxruntime` module whose `run()` suspends Python until the JS promise settles
  (`pyodide.ffi.run_sync`, which relies on WebAssembly JSPI).
- PDFs are rendered with [pdf.js](https://mozilla.github.io/pdf.js/) at 200 dpi and handed to Indra as grayscale pages,
  the same input Indra's own PDF loader produces. A PDF's text layer is not used: every page is OCR'd.

## Pictures

Pictures and figures are not extracted. The Indra code can write `![](picture-k)` for picture regions, but it needs a
fourth ("picture") channel from `det.onnx`, and the released detector (v1.2.0, same file on `main`) has only three, so no
picture is ever detected and the Markdown simply omits them. Captions are still read as text.

## Browser support

Needs WebAssembly JSPI: current Chrome and Edge. Browsers without it show an explanatory message. Everything runs on one
thread (multi-threading needs cross-origin isolation, which static hosting can't set), so expect roughly a second or
two per page after the models have loaded.

## Model sets

| Choice | Download | Gives you |
|---|---|---|
| Latin text | 9 MB | line detection, Latin OCR, layout and reading order |
| Text, tables and math | 57 MB | + learned table structure, LaTeX math, language model |
| Everything | 114 MB | + CJK, Arabic/Hebrew, other scripts and handwriting |

## Develop

```bash
pnpm install
pnpm dev
```

Vite, React, TypeScript, Tailwind and shadcn/ui. `src/lib/manifest.json` pins the size and sha256 of every model file at
Hugging Face revision `v1.2.0`.

## License

The code here is a demo around [Indra](https://github.com/datalab-to/indra), which is Apache-2.0
([`python/indra_ocr/LICENSE`](python/indra_ocr/LICENSE)). The model weights are **not** in this repository: they are
fetched from Hugging Face at runtime and fall under Datalab's modified OpenRAIL-M license
([`MODEL_LICENSE`](python/indra_ocr/MODEL_LICENSE)): free for research, personal use and qualifying startups, and not
for use that competes with Datalab's API.
