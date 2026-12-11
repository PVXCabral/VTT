"""Mestre de mentira, sem IA, para testar a mesa sem gastar com a API.

Ele não entende as ações: só pede um teste de Percepção a quem agiu e narra
algo genérico. Serve para ver fichas, rolagens e o fluxo de rodadas funcionando.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from .ferramentas import Executor
from .sala import Sala


class MestreSimulado:
    async def conduzir(
        self,
        sala: Sala,
        executor: Executor,
        ao_narrar: Callable[[str], Awaitable[None]],
        entrada: str | None,
    ) -> str:
        if sala.rodada == 0:
            texto = (
                f'(Mestre simulado) A aventura "{sala.titulo}" começa. '
                f"{sala.cenario[:400]} O que vocês fazem?"
            )
            await ao_narrar(texto)
            return texto
        agiram = [
            j.personagem_id
            for j in sala.jogadores.values()
            if j.id in sala.acoes and j.personagem_id in sala.fichas
        ]
        resultados = {}
        if agiram:
            import json

            texto, _ = await executor.executar(
                "pedir_teste",
                {
                    "alvos": agiram,
                    "tipo": "pericia",
                    "nome": "Percepção",
                    "cd": 12,
                    "motivo": "teste do mestre simulado",
                },
            )
            for r in json.loads(texto).get("resultados", []):
                resultados[r["alvo"]] = r["sucesso"]
        partes = ["(Mestre simulado)"]
        for personagem_id, sucesso in resultados.items():
            nome = sala.fichas[personagem_id].nome
            partes.append(
                f"{nome} {'nota algo estranho nas sombras' if sucesso else 'não percebe nada'}."
            )
        partes.append("A estrada segue adiante. O que vocês fazem?")
        texto = " ".join(partes)
        await ao_narrar(texto)
        return texto
