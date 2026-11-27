import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }

// https://vite.dev/config/
export default defineConfig({
  // relative asset paths so the build works under any GitHub Pages sub-path
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  worker: { format: 'es' },
  define: {
    // Pyodide and ONNX Runtime Web load their .wasm payloads from a CDN; the URLs must match these exact versions
    __PYODIDE_VERSION__: JSON.stringify(pkg.dependencies.pyodide),
    __ORT_VERSION__: JSON.stringify(pkg.dependencies['onnxruntime-web']),
  },
})
