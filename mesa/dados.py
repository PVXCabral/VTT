"""Rolagem de dados. Todo resultado de dado do jogo sai daqui, no servidor."""

from __future__ import annotations

import re
import secrets
from dataclasses import dataclass, field

_TERMO = re.compile(r"\s*([+-])?\s*(?:(\d*)d(\d+)|(\d+))\s*", re.IGNORECASE)
MAX_DADOS = 100
MAX_LADOS = 1000


class ExpressaoInvalida(ValueError):
    """A expressão não é uma soma de dados e números, como 2d6+3."""


@dataclass
class Rolagem:
    expressao: str
    dados: list[tuple[int, list[int]]] = field(default_factory=list)  # (lados, valores)
    modificador: int = 0
    total: int = 0

    def detalhe(self) -> str:
        partes = [f"{len(v)}d{lados}[{', '.join(map(str, v))}]" for lados, v in self.dados]
        if self.modificador:
            partes.append(f"{self.modificador:+d}")
        return " ".join(partes) or str(self.modificador)


def d(lados: int) -> int:
    return secrets.randbelow(lados) + 1


def rolar(expressao: str, critico: bool = False) -> Rolagem:
    """Rola uma expressão como ``2d6+1d4-1``. Em crítico, a quantidade de dados dobra."""
    texto = expressao.replace(" ", "")
    if not texto:
        raise ExpressaoInvalida("expressão vazia")
    rolagem = Rolagem(expressao=expressao.strip())
    posicao = 0
    total_dados = 0
    while posicao < len(texto):
        termo = _TERMO.match(texto, posicao)
        if not termo or termo.end() == posicao:
            raise ExpressaoInvalida(f"não entendi '{expressao}'")
        if posicao > 0 and termo.group(1) is None:
            raise ExpressaoInvalida(f"falta + ou - em '{expressao}'")
        sinal = -1 if termo.group(1) == "-" else 1
        if termo.group(3):
            quantidade = int(termo.group(2) or 1) * (2 if critico else 1)
            lados = int(termo.group(3))
            total_dados += quantidade
            if quantidade < 1 or lados < 2 or lados > MAX_LADOS or total_dados > MAX_DADOS:
                raise ExpressaoInvalida(f"dados demais ou inválidos em '{expressao}'")
            valores = [d(lados) for _ in range(quantidade)]
            rolagem.dados.append((lados, valores))
            rolagem.total += sinal * sum(valores)
        else:
            rolagem.modificador += sinal * int(termo.group(4))
            rolagem.total += sinal * int(termo.group(4))
        posicao = termo.end()
    return rolagem


def d20(vantagem: str = "normal") -> tuple[int, list[int]]:
    """Rola o d20 de um teste. Devolve (valor usado, dados rolados)."""
    if vantagem == "normal":
        valor = d(20)
        return valor, [valor]
    a, b = d(20), d(20)
    return (max(a, b) if vantagem == "vantagem" else min(a, b)), [a, b]
