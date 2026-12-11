"""Chapter splitting and length fitting for tools/prepare_adventure.py, offline."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

import prepare_adventure as prep  # noqa: E402


def test_split_follows_increasing_chapter_headings_and_stops_at_appendix():
    pages = [
        "Cover",
        "Chapter 1: Start\nbody",
        "Chapter 3: Mention of a later chapter\nnot a start",
        "more of one",
        "Chapter 2: Middle\nbody",
        "Appendix A: Items\nstats",
    ]
    chapters = prep.split_chapters(pages)
    assert [(c.number, c.first_page, c.last_page) for c in chapters] == [
        (0, 0, 0),
        (1, 1, 3),
        (2, 4, 4),
    ]
    assert "not a start" in chapters[1].text
    assert "stats" not in chapters[-1].text


def test_fit_cuts_at_a_sentence_boundary_within_the_limit():
    text = "Primeira frase. " * 50
    fitted, cut = prep.fit(text, 100)
    assert cut and len(fitted) <= 100 and fitted.endswith(".")
    assert prep.fit("curto", 100) == ("curto", False)
