import hashlib
import io
import tarfile

import numpy as np
import pytest

from groundwork import data
from groundwork.score import first, ndcg, recall, spread
from groundwork.search import Keywords, blend, scale, top, words

DOCS = ["Aspirin lowers the risk of a second heart attack.", "Mice fed sugar gained weight.", "Statins lower cholesterol in adults.", ""]


def test_words_match_across_endings_and_case():
    assert words("The Statins LOWERED risks") == words("statin lowers risk")


def test_keyword_search_finds_the_right_text_and_ignores_unknown_words():
    k = Keywords(DOCS)
    assert top(k.scores("does a statin lower cholesterol?"), 1)[0] == 2
    assert not k.scores("zebra quantum").any()


def test_rare_words_count_for_more():
    k = Keywords(["cat dog", "cat bird", "cat fish"])
    assert k.scores("bird")[1] > k.scores("cat")[1]


def test_blend_ends_match_each_method():
    a, b = np.array([3.0, 1, 2]), np.array([0.1, 0.9, 0.5])
    assert top(blend(a, b, 0), 3).tolist() == top(a, 3).tolist()
    assert top(blend(a, b, 1), 3).tolist() == top(b, 3).tolist()
    assert not scale(np.ones(3)).any()


def test_top_breaks_ties_the_same_way_every_time():
    assert top(np.array([1.0, 2, 2, 0]), 3).tolist() == [1, 2, 0]
    assert len(top(np.array([1.0]), 10)) == 1


def test_scores_against_answers_worked_out_by_hand():
    assert ndcg(["a", "b"], {"a"}) == 1
    assert ndcg(["b", "a"], {"a"}) == pytest.approx(1 / np.log2(3))
    assert ndcg(["a", "x", "b"], {"a", "b"}) == pytest.approx((1 + 0.5) / (1 + 1 / np.log2(3)))
    assert ndcg(["x"], {"a"}) == 0
    assert recall(["a", "x"], {"a", "b"}, 10) == 0.5
    assert first(["x", "a"], {"a"}) == 0.5 and first(["x"], {"a"}) == 0


def test_range_holds_the_average_and_repeats():
    v = [0, 1] * 50
    low, high = spread(v)
    assert low < 0.5 < high and (low, high) == spread(v)


def test_a_download_with_the_wrong_checksum_is_thrown_away(tmp_path, monkeypatch):
    src = tmp_path / "x.tar.gz"
    with tarfile.open(src, "w:gz") as t:
        info = tarfile.TarInfo("hello.txt")
        info.size = 2
        t.addfile(info, io.BytesIO(b"hi"))
    good = hashlib.sha256(src.read_bytes()).hexdigest()
    monkeypatch.setattr(data, "CACHE", tmp_path / "cache")
    monkeypatch.setitem(data.FILES, "bad", (src.as_uri(), "0" * 64))
    monkeypatch.setitem(data.FILES, "good", (src.as_uri(), good))
    with pytest.raises(ValueError):
        data.fetch("bad")
    assert not (tmp_path / "cache/bad/hello.txt").exists()
    assert (data.fetch("good") / "hello.txt").read_text() == "hi"
    assert data.fetch("good") == tmp_path / "cache/good"
