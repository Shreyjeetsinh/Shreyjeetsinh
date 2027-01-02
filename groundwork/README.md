# Groundwork

[![Groundwork](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/groundwork.yml/badge.svg?branch=main)](https://github.com/Shreyjeetsinh/Shreyjeetsinh/actions/workflows/groundwork.yml)

Document search with a score on it. It finds the right paper for a claim out of 5,183, then the sentence that proves it, and every change is marked against answers written by experts.

Most "chat with your documents" demos never say how often the search is right. This one is measured on [SciFact](https://github.com/allenai/scifact), a public benchmark of scientific claims, so the numbers can be compared with published ones. Python, ONNX Runtime and NumPy. Built with Claude Code.

## Results

300 claims the settings were never tuned on. Higher is better.

| Search | Ranking score (nDCG@10) | Right paper in the top 10 | Right paper in the top 100 |
| --- | --- | --- | --- |
| Keywords (BM25) | 0.684 | 81.1% | 92.1% |
| Meaning (MiniLM embeddings) | 0.645 | 78.3% | 92.5% |
| **Both, blended** | **0.736** | **85.2%** | **95.2%** |

- The blend beats keywords by 0.051, with a 95% range of 0.034 to 0.069, so the gain isn't luck.
- Given the right paper, a sentence the experts marked as evidence is in the top 3 for 83.3% of 209 pairs.
- A search takes 24 ms at the median on a 4-core CPU, with no paid API.

The full output is in [`results.json`](results.json).

## Decisions worth reading

| Question | Answer | Where |
| --- | --- | --- |
| How are the settings chosen? | On the 809 training claims only. The 300 test claims are scored once, with the winner | `groundwork/evaluate.py` |
| How is a real gain told from noise? | The test claims are resampled and the difference is given as a range | `spread` in `groundwork/score.py` |
| What stops a later change making it worse? | GitHub runs the benchmark on every change and fails if a score drops by more than 0.005 | `.github/workflows/groundwork.yml` |
| Can a changed download alter the score? | No. The data and the model are pinned to a checksum | `groundwork/data.py` |

## Run it

```bash
pip install -r requirements.txt
python -m groundwork.evaluate
pytest
```

The first run downloads the benchmark and the model, then takes a few minutes to read every abstract. Later runs reuse that.

## Limits

- It finds evidence. It doesn't write answers, and it doesn't judge whether a claim is true.
- SciFact is short English science abstracts. Your documents will score differently, and the first job on a real project is to write a test set from them.
- The search compares a claim with every abstract. That is fast at this size. Millions of documents would need an index such as pgvector's HNSW.
- The embedding model is small. A larger one should score higher and run slower.
