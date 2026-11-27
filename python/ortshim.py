"""A minimal stand-in for the `onnxruntime` Python package, backed by ONNX Runtime Web.

Indra OCR calls `InferenceSession(...).run(...)` synchronously. In the browser the real ONNX Runtime
is the async JS library, so every call is handed to it through `pyodide.ffi.run_sync` (JSPI), which
suspends the Python stack until the JS promise settles.
"""

import sys
import types
from dataclasses import dataclass

import numpy as np
from pyodide.ffi import run_sync, to_js
import js

_bridge = js.globalThis.__ortBridge  # set by the host before Python starts

_DTYPES = {
    "float32": np.float32,
    "int64": np.int64,
    "int32": np.int32,
    "bool": np.bool_,
    "uint8": np.uint8,
    "int8": np.int8,
    "float64": np.float64,
}


@dataclass
class NodeArg:
    name: str
    shape: list
    type: str = ""


class GraphOptimizationLevel:
    ORT_ENABLE_ALL = 99


class SessionOptions:
    def __init__(self):
        self.intra_op_num_threads = 1
        self.inter_op_num_threads = 1
        self.graph_optimization_level = GraphOptimizationLevel.ORT_ENABLE_ALL
        self.enable_cpu_mem_arena = False


class RunOptions:
    def add_run_config_entry(self, *a):
        pass


class InferenceSession:
    def __init__(self, path, sess_options=None, providers=None):
        name = str(path).rsplit("/", 1)[-1]
        info = run_sync(_bridge.create(name))
        self._id = info.id
        self._inputs = [NodeArg(i.name, list(i.shape.to_py()), i.type) for i in info.inputs]
        self._outputs = [NodeArg(o, [], "") for o in info.outputs.to_py()]
        self._meta = info.metadata.to_py()

    def get_inputs(self):
        return self._inputs

    def get_outputs(self):
        return self._outputs

    def get_modelmeta(self):
        return types.SimpleNamespace(custom_metadata_map=dict(self._meta))

    def run(self, output_names, input_feed, run_options=None):
        feed = []
        for name, arr in input_feed.items():
            a = np.asarray(arr)  # not ascontiguousarray: that turns 0-d scalars into 1-d
            if not a.flags.c_contiguous:
                a = a.copy(order="C")
            feed.append(
                {
                    "name": name,
                    "type": a.dtype.name,
                    "dims": list(a.shape),
                    "bytes": a.tobytes(),
                }
            )
        res = run_sync(
            _bridge.run(self._id, to_js(output_names) if output_names else None, to_js(feed, dict_converter=js.Object.fromEntries))
        )
        outs = []
        for r in res.to_py():
            dt = _DTYPES[r["type"]]
            outs.append(np.frombuffer(r["bytes"], dtype=dt).reshape(r["dims"]).copy())
        return outs


def install():
    m = types.ModuleType("onnxruntime")
    m.InferenceSession = InferenceSession
    m.SessionOptions = SessionOptions
    m.RunOptions = RunOptions
    m.GraphOptimizationLevel = GraphOptimizationLevel
    m.get_available_providers = lambda: ["CPUExecutionProvider"]
    sys.modules["onnxruntime"] = m
