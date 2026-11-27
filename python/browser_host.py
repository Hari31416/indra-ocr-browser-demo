"""Glue between the browser worker and the vendored `indra_ocr` package (unmodified upstream code)."""

import json
import sys
from pathlib import Path

import numpy as np

import ortshim

ortshim.install()  # `import onnxruntime` inside indra_ocr now resolves to the ONNX Runtime Web bridge

from indra_ocr.pipeline import OrtOCR  # noqa: E402

_ocr = None


def init(math: bool, furniture: bool = False) -> None:
    """Create the pipeline from the model folder the worker filled in /models."""
    global _ocr
    _ocr = OrtOCR(Path("/models"), threads=1, math=math, furniture=furniture)


def read_page(buf, height: int, width: int) -> str:
    """OCR one grayscale page (height x width uint8) and return the result as JSON."""
    gray = np.frombuffer(buf.to_py(), dtype=np.uint8).reshape(height, width)
    page = _ocr(gray)
    return json.dumps(
        {
            "markdown": page.markdown or "",
            "source": page.source,
            "rotation": page.rotation,
            "skew": page.skew,
            "vertical": page.vertical,
            "timings": page.timings,
            "lines": [{"box": ln.box, "text": ln.text, "conf": ln.conf} for ln in page.lines],
            "blocks": page.blocks,
        },
        default=lambda o: o.item() if hasattr(o, "item") else str(o),
    )
