# Vendored Indra OCR

`indra_ocr/` is a copy of https://github.com/datalab-to/indra at commit `0bd59f72b31e2e4dbeded4b59fac80cc7eca3250`
(version 1.2.0, Apache-2.0, see `indra_ocr/LICENSE`; the model weights have their own license, `indra_ocr/MODEL_LICENSE`).
Left out: `viewer.py`, `cli.py` and `__main__.py`, which the browser does not use.

Changes to upstream code (everything else is byte-identical):

- `table_rel.py`, `_mean_logit`: `starts` is cast to `np.intp` instead of `np.int64`. On wasm32 numpy's index type is
  `int32`, and `np.add.reduceat` refuses `int64` indices.

Browser-only additions: `ortshim.py` (an `onnxruntime` stand-in that calls ONNX Runtime Web) and `browser_host.py`.
