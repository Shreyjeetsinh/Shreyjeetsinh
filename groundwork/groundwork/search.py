"""Keyword search, meaning search, and a blend of both."""
import re
from collections import Counter

import numpy as np
import snowballstemmer

_STOP = set("a an and are as at be but by for from has have in into is it its of on or that the their these this to was were which with".split())
_stem = snowballstemmer.stemmer("english")


def words(text: str) -> list[str]:
    return _stem.stemWords([w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOP])


class Keywords:
    """BM25 with the weights worked out once, so a query is a few array additions."""

    def __init__(self, texts: list[str], k1: float = 1.2, b: float = 0.75):
        docs = [Counter(words(t)) for t in texts]
        size = np.array([sum(d.values()) for d in docs], dtype=np.float32)
        norm = k1 * (1 - b + b * size / max(size.mean(), 1))
        found: dict[str, tuple[list[int], list[int]]] = {}
        for i, d in enumerate(docs):
            for w, n in d.items():
                ids, counts = found.setdefault(w, ([], []))
                ids.append(i)
                counts.append(n)
        self.n = len(docs)
        self.index = {}
        for w, (ids, counts) in found.items():
            at, tf = np.array(ids), np.array(counts, dtype=np.float32)
            rare = np.log(1 + (self.n - len(ids) + 0.5) / (len(ids) + 0.5))
            self.index[w] = (at, (rare * tf * (k1 + 1) / (tf + norm[at])).astype(np.float32))

    def scores(self, query: str) -> np.ndarray:
        out = np.zeros(self.n, dtype=np.float32)
        for w in words(query):
            if w in self.index:
                at, s = self.index[w]
                out[at] += s
        return out


class Embedder:
    """all-MiniLM-L6-v2 on the CPU."""

    def __init__(self, folder, threads: int = 0):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self.tok = Tokenizer.from_file(str(folder / "onnx" / "tokenizer.json"))
        self.tok.enable_truncation(max_length=256)
        self.tok.enable_padding(pad_id=0, pad_token="[PAD]")
        o = ort.SessionOptions()
        o.intra_op_num_threads = threads
        self.net = ort.InferenceSession(str(folder / "onnx" / "model.onnx"), o, providers=["CPUExecutionProvider"])

    def __call__(self, texts: list[str], batch: int = 32) -> np.ndarray:
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))  # similar lengths together, less padding
        out = np.zeros((len(texts), 384), dtype=np.float32)
        for i in range(0, len(order), batch):
            at = order[i:i + batch]
            enc = self.tok.encode_batch([texts[j] for j in at])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            hidden = self.net.run(None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)})[0]
            mean = (hidden * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)
            out[at] = mean / np.linalg.norm(mean, axis=1, keepdims=True)
        return out


def scale(s: np.ndarray) -> np.ndarray:
    """Puts one query's scores between 0 and 1 so the two kinds can be added."""
    low, high = s.min(), s.max()
    return (s - low) / (high - low) if high > low else np.zeros_like(s)


def blend(keyword: np.ndarray, meaning: np.ndarray, weight: float) -> np.ndarray:
    """weight is the share given to meaning."""
    return (1 - weight) * scale(keyword) + weight * scale(meaning)


def top(s: np.ndarray, k: int) -> np.ndarray:
    k = min(k, len(s))
    best = np.argpartition(-s, k - 1)[:k]
    return best[np.lexsort((best, -s[best]))]
