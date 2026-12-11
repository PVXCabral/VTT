"""Divisão do livro em capítulos e corte de tamanho, sem rede."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

import prepare_adventure as prep  # noqa: E402


def test_capitulos_crescentes_e_apendice_encerra():
    paginas = [
        "Capa",
        "Chapter 1: Start\ncorpo",
        "Chapter 3: Mention\nnão é início",
        "mais",
        "Chapter 2: Middle\ncorpo",
        "Appendix A: Items\nstats",
    ]
    capitulos = prep.split_chapters(paginas)
    assert [(c.number, c.first_page, c.last_page) for c in capitulos] == [
        (0, 0, 0),
        (1, 1, 3),
        (2, 4, 4),
    ]
    assert "stats" not in capitulos[-1].text


def test_corte_no_fim_de_frase():
    texto, cortou = prep.fit("Primeira frase. " * 50, 100)
    assert cortou and len(texto) <= 100 and texto.endswith(".")
    assert prep.fit("curto", 100) == ("curto", False)
