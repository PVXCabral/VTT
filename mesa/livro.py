"""Busca simples no texto do livro da aventura, página por página.

O livro fica em ``adventures/<nome>/paginas/`` (gerado por
tools/prepare_adventure.py) e nunca vai para o Git. O mestre IA consulta só os
trechos de que precisa, em vez de carregar o livro inteiro em cada rodada.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from pathlib import Path

from .ficha import normalizar

JANELA = 3500
MAX_PAGINAS = 2


def _palavras(texto: str) -> list[str]:
    return [p for p in normalizar(texto).split("_") if len(p) >= 3]


class Livro:
    def __init__(self, pasta: Path) -> None:
        arquivos = sorted((pasta / "paginas").glob("*.txt"))
        if not arquivos:
            raise FileNotFoundError(f"nenhuma página em {pasta / 'paginas'}")
        self.paginas = [a.read_text(encoding="utf-8") for a in arquivos]
        self.numeros = [int(re.sub(r"\D", "", a.stem) or 0) for a in arquivos]
        self.contagens = [Counter(_palavras(t)) for t in self.paginas]
        frequencia = Counter()
        for contagem in self.contagens:
            frequencia.update(set(contagem))
        total = len(self.paginas)
        self.idf = {p: math.log(1 + total / n) for p, n in frequencia.items()}

    def buscar(self, consulta: str) -> str:
        termos = list(dict.fromkeys(_palavras(consulta)))
        if not termos:
            return "Consulta vazia."
        pontos = []
        for i, contagem in enumerate(self.contagens):
            nota = sum(
                self.idf.get(t, 0) * (1 + math.log(contagem[t])) for t in termos if contagem[t]
            )
            # Bônus quando a página tem todos os termos.
            if all(contagem[t] for t in termos):
                nota *= 1.5
            if nota:
                pontos.append((nota, i))
        if not pontos:
            return f"Nada encontrado para '{consulta}'."
        trechos = []
        for _, i in sorted(pontos, reverse=True)[:MAX_PAGINAS]:
            texto = self.paginas[i]
            alvo = normalizar(texto)
            posicao = min((alvo.find(t) for t in termos if alvo.find(t) >= 0), default=0)
            inicio = max(0, posicao - 400)
            trecho = texto[inicio : inicio + JANELA]
            trechos.append(f"[página {self.numeros[i]}]\n{trecho}")
        return "\n\n---\n\n".join(trechos)


def listar_aventuras(pasta: Path) -> list[dict]:
    """Aventuras preparadas: nome, se tem livro pesquisável e os capítulos resumidos."""
    if not pasta.is_dir():
        return []
    lista = []
    for sub in sorted(p for p in pasta.iterdir() if p.is_dir()):
        capitulos = []
        for md in sorted(sub.glob("*.md")):
            texto = md.read_text(encoding="utf-8")
            capitulos.append(
                {
                    "arquivo": md.name,
                    "titulo": (texto.splitlines() or [md.stem])[0].lstrip("# ").strip(),
                    "cenario": _bloco(texto, "## Cenário público"),
                    "orientacao": _bloco(texto, "## Orientação privada do mestre"),
                }
            )
        lista.append(
            {
                "nome": sub.name,
                "pesquisavel": (sub / "paginas").is_dir(),
                "capitulos": capitulos,
            }
        )
    return lista


def _bloco(texto: str, titulo: str) -> str:
    """Primeiro bloco ```text depois do título da seção."""
    inicio = texto.find(titulo)
    if inicio < 0:
        return ""
    abre = texto.find("```text\n", inicio)
    fecha = texto.find("\n```", abre + 8)
    return texto[abre + 8 : fecha].strip() if abre >= 0 and fecha >= 0 else ""
