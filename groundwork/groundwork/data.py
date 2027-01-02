"""Downloads and checks the public files this project is scored on."""
import hashlib
import json
import os
import pathlib
import tarfile
import urllib.request

CACHE = pathlib.Path(os.environ.get("GROUNDWORK_CACHE", pathlib.Path.home() / ".cache" / "groundwork"))
FILES = {
    # SciFact: 5,183 science abstracts and expert-written claims (Wadden et al., 2020)
    "scifact": ("https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz",
                "11c621288d41ac144d29b13b0f8503b3820b7d6e8b1f6ff24dff335c196d76be"),
    # all-MiniLM-L6-v2, a small open embedding model that runs on a CPU
    "minilm": ("https://chroma-onnx-models.s3.amazonaws.com/all-MiniLM-L6-v2/onnx.tar.gz",
               "913d7300ceae3b2dbc2c50d1de4baacab4be7b9380491c27fab7418616a16ec3"),
}


def fetch(name: str) -> pathlib.Path:
    """Returns the unpacked folder. A file whose checksum is wrong is never unpacked."""
    url, want = FILES[name]
    folder = CACHE / name
    if (folder / ".ok").exists():
        return folder
    folder.mkdir(parents=True, exist_ok=True)
    archive = folder / "download.tar.gz"
    urllib.request.urlretrieve(url, archive)
    got = hashlib.sha256(archive.read_bytes()).hexdigest()
    if got != want:
        archive.unlink()
        raise ValueError(f"{name}: the download doesn't match its checksum")
    with tarfile.open(archive) as t:
        t.extractall(folder, filter="data")
    archive.unlink()
    (folder / ".ok").touch()
    return folder


def lines(path: pathlib.Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text().splitlines() if x]


def scifact() -> tuple[list[dict], list[dict], list[dict]]:
    """Abstracts, claims for tuning, and claims for the final score."""
    d = fetch("scifact") / "data"
    return lines(d / "corpus.jsonl"), lines(d / "claims_train.jsonl"), lines(d / "claims_dev.jsonl")
