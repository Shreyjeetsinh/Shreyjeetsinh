"""Scores each search method on SciFact. Settings are chosen on the training claims and the dev claims are scored once.

    python -m groundwork.evaluate [--check results.json]
"""
import argparse
import json
import pathlib
import sys
import time

import numpy as np

from .data import CACHE, fetch, scifact
from .score import first, ndcg, recall, spread
from .search import Embedder, Keywords, blend, top

WEIGHTS = [round(x * 0.1, 1) for x in range(11)]


def passages(corpus):
    """Every sentence, with its abstract's place in the list."""
    return [(i, j, s) for i, d in enumerate(corpus) for j, s in enumerate(d["abstract"])]


def cached(name: str, make):
    p = CACHE / f"{name}.npy"
    if not p.exists():
        np.save(p, make())
    return np.load(p)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", type=pathlib.Path, help="fail if a score drops by more than 0.005 from this file")
    ap.add_argument("--out", type=pathlib.Path)
    a = ap.parse_args()
    corpus, train, dev = scifact()
    place = {d["doc_id"]: i for i, d in enumerate(corpus)}
    texts = [d["title"] + " " + " ".join(d["abstract"]) for d in corpus]
    embed = Embedder(fetch("minilm"))
    kw = Keywords(texts)
    vec = cached("abstracts", lambda: embed(texts))

    def ready(claims):
        q = embed([c["claim"] for c in claims])
        return [(kw.scores(c["claim"]), vec @ v, {place[d] for d in c["cited_doc_ids"]}) for c, v in zip(claims, q)]

    tune = ready(train)
    by_weight = {w: float(np.mean([ndcg(list(top(blend(k, m, w), 10)), right) for k, m, right in tune])) for w in WEIGHTS}
    weight = max(by_weight, key=by_weight.get)

    test = ready(dev)
    methods = {"keywords": lambda k, m: k, "meaning": lambda k, m: m, "blend": lambda k, m: blend(k, m, weight)}
    out = {"claims": len(dev), "abstracts": len(corpus), "weight": weight, "tuning_ndcg": by_weight, "methods": {}}
    per = {}
    for name, f in methods.items():
        ranked = [list(top(f(k, m), 100)) for k, m, _ in test]
        rights = [r for *_, r in test]
        per[name] = np.array([ndcg(r, x) for r, x in zip(ranked, rights)])
        out["methods"][name] = {
            "ndcg10": float(per[name].mean()), "ndcg10_range": spread(per[name]),
            "recall10": float(np.mean([recall(r, x, 10) for r, x in zip(ranked, rights)])),
            "recall100": float(np.mean([recall(r, x, 100) for r, x in zip(ranked, rights)])),
            "mrr10": float(np.mean([first(r, x) for r, x in zip(ranked, rights)])),
        }
    for other in ("keywords", "meaning"):
        d = per["blend"] - per[other]
        out[f"blend_minus_{other}"] = {"ndcg10": float(d.mean()), "range": spread(d)}

    # Which sentence proves it? Scored where SciFact's experts marked the evidence, given the right abstract.
    hit = {1: [], 3: []}
    for c in dev:
        q = embed([c["claim"]])[0]
        for doc, sets in c["evidence"].items():
            sents = corpus[place[int(doc)]]["abstract"]
            s = blend(Keywords(sents).scores(c["claim"]), embed(sents) @ q, weight)
            marked = {i for e in sets for i in e["sentences"]}
            for k in hit:
                hit[k].append(bool(marked & set(top(s, k).tolist())))
    out["evidence_sentence"] = {"pairs": len(hit[1]), "top1": float(np.mean(hit[1])), "top3": float(np.mean(hit[3])), "top3_range": spread(hit[3])}

    times = []
    for c in dev:
        t = time.perf_counter()
        top(blend(kw.scores(c["claim"]), vec @ embed([c["claim"]])[0], weight), 10)
        times.append((time.perf_counter() - t) * 1000)
    out["query_ms"] = {"p50": float(np.percentile(times, 50)), "p95": float(np.percentile(times, 95))}

    out = json.loads(json.dumps(out), parse_float=lambda x: round(float(x), 4))
    print(json.dumps(out, indent=1))
    if a.out:
        a.out.write_text(json.dumps(out, indent=1) + "\n")
    if a.check:
        old = json.loads(a.check.read_text())
        drops = [f"{m} {k}: {v[k]} to {out['methods'][m][k]}" for m, v in old["methods"].items() for k in ("ndcg10", "recall10") if out["methods"][m][k] < v[k] - 0.005]
        if out["evidence_sentence"]["top3"] < old["evidence_sentence"]["top3"] - 0.005:
            drops.append("evidence sentence top 3")
        if drops:
            print("Worse than before:", *drops, sep="\n  ", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
