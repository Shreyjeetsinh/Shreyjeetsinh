"""Ranking scores, with a range that shows how far chance could move them."""
import numpy as np


def ndcg(ranked: list, right: set, k: int = 10) -> float:
    """1.0 when every right answer is at the top. Later places count for less."""
    gain = sum(1 / np.log2(i + 2) for i, d in enumerate(ranked[:k]) if d in right)
    return float(gain / sum(1 / np.log2(i + 2) for i in range(min(k, len(right)))))


def recall(ranked: list, right: set, k: int) -> float:
    return len(set(ranked[:k]) & right) / len(right)


def first(ranked: list, right: set, k: int = 10) -> float:
    return next((1 / (i + 1) for i, d in enumerate(ranked[:k]) if d in right), 0.0)


def spread(values, rounds: int = 10_000, seed: int = 7) -> tuple[float, float]:
    """95% bootstrap range for an average, drawing whole questions again."""
    v = np.asarray(values, dtype=np.float64)
    draws = np.random.default_rng(seed).integers(0, len(v), (rounds, len(v)))
    return tuple(float(x) for x in np.percentile(v[draws].mean(1), [2.5, 97.5]))
