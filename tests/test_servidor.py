"""Servidor de ponta a ponta com o mestre simulado (sem IA)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mesa.config import Config
from mesa.livro import Livro, listar_aventuras
from mesa.servidor import criar_app

FICHA = {
    "nome": "Tika Waylan",
    "classe": "Guerreira",
    "atributos": {"des": 16},
    "pericias_proficientes": ["Percepção"],
}


@pytest.fixture
def cliente(tmp_path):
    config = Config(
        mestre="simulado",
        pasta_dados=tmp_path / "dados",
        pasta_aventuras=tmp_path / "adv",
        chave_anfitriao="segredo",
        segundos_para_rolar=5,
    )
    # Com "with", todas as conexões compartilham um único event loop, como no uvicorn.
    with TestClient(criar_app(config)) as c:
        yield c


def esperar(ws, tipo, limite=60):
    vistos = []
    for _ in range(limite):
        m = ws.receive_json()
        vistos.append(m)
        if m["tipo"] == tipo:
            return m, vistos
    raise AssertionError(f"não chegou {tipo}: {[v['tipo'] for v in vistos]}")


def test_chave_errada_e_mesa_inexistente(cliente):
    r = cliente.post("/api/salas", json={"chave": "errada", "nome": "Ana", "titulo": "X"})
    assert r.status_code == 403
    assert (
        cliente.post("/api/entrar", json={"codigo": "ZZZZZZZZ", "nome": "Bia"}).status_code == 404
    )
    assert cliente.post("/api/aventuras", json={"chave": "errada"}).status_code == 403


def test_partida_completa(cliente):
    sala = cliente.post(
        "/api/salas",
        json={
            "chave": "segredo",
            "nome": "Ana",
            "titulo": "Sombra",
            "cenario": "Solace arde.",
            "orientacao": "secreto",
        },
    ).json()
    codigo = sala["codigo"]
    bia = cliente.post("/api/entrar", json={"codigo": codigo, "nome": "Bia"}).json()

    with (
        cliente.websocket_connect(f"/ws?codigo={codigo}&token={sala['token']}") as ana_ws,
        cliente.websocket_connect(f"/ws?codigo={codigo}&token={bia['token']}") as bia_ws,
    ):
        estado, _ = esperar(bia_ws, "estado")
        assert estado["estado"]["orientacao"] is None  # jogadora não vê a orientação privada

        # Jogadora não pode começar; ficha inválida é recusada com mensagem legível.
        bia_ws.send_json({"tipo": "comecar"})
        assert "anfitrião" in esperar(bia_ws, "erro")[0]["texto"]
        bia_ws.send_json({"tipo": "salvar_ficha", "ficha": {**FICHA, "nivel": 99}})
        assert "nivel" in esperar(bia_ws, "erro")[0]["texto"]

        ana_ws.send_json({"tipo": "salvar_ficha", "ficha": {**FICHA, "nome": "Caramon"}})
        esperar(ana_ws, "aviso")
        bia_ws.send_json({"tipo": "salvar_ficha", "ficha": FICHA})
        esperar(bia_ws, "aviso")

        ana_ws.send_json({"tipo": "comecar"})
        esperar(ana_ws, "narracao_fim")
        estado, _ = esperar(ana_ws, "estado")
        while estado["estado"]["fase"] != "jogo" or estado["estado"]["mestre_ocupado"]:
            estado, _ = esperar(ana_ws, "estado")
        assert estado["estado"]["rodada"] == 1

        ana_ws.send_json({"tipo": "acao", "texto": "Caramon vigia a porta."})
        bia_ws.send_json({"tipo": "acao", "texto": "Tika procura pistas."})
        # Todos agiram: o mestre simulado pede Percepção a cada um.
        for ws in (ana_ws, bia_ws):
            pedido, _ = esperar(ws, "pedido_rolagem")
            assert pedido["descricao"].startswith("Percepção (+")
            ws.send_json({"tipo": "responder_rolagem", "id": pedido["id"]})
        _, vistos = esperar(bia_ws, "narracao_fim")
        rolagens = [
            v["evento"]
            for v in vistos
            if v["tipo"] == "evento" and v["evento"]["tipo"] == "rolagem"
        ]
        assert len(rolagens) == 2 and all(
            r["bonus"] == 2 for r in rolagens
        )  # Sab 10 + proficiência 2
        assert any(v["tipo"] == "narracao_parcial" for v in vistos)

        bia_ws.send_json({"tipo": "chat", "texto": "/r não é ação"})
        bia_ws.send_json({"tipo": "rolar", "expressao": "2d6+1"})
        evento, _ = esperar(bia_ws, "evento")
        while evento["evento"]["tipo"] != "rolagem_livre":
            evento, _ = esperar(bia_ws, "evento")
        assert 3 <= evento["evento"]["total"] <= 13

    # Estado persistido: reabrir a mesa traz fichas e log.
    with cliente.websocket_connect(f"/ws?codigo={codigo}&token={bia['token']}") as ws:
        log = ws.receive_json()
        assert log["tipo"] == "log" and any(e["tipo"] == "narracao" for e in log["eventos"])


def test_token_invalido_fecha_conexao(cliente):
    sala = cliente.post(
        "/api/salas", json={"chave": "segredo", "nome": "Ana", "titulo": "X"}
    ).json()
    with pytest.raises(Exception):
        with cliente.websocket_connect(f"/ws?codigo={sala['codigo']}&token=falso") as ws:
            ws.receive_json()


def test_livro_e_aventuras(tmp_path: Path):
    pasta = tmp_path / "sombra"
    (pasta / "paginas").mkdir(parents=True)
    (pasta / "paginas" / "001.txt").write_text("Solace is a town in the trees.", encoding="utf-8")
    (pasta / "paginas" / "002.txt").write_text(
        "Baaz Draconian\nArmor Class 15\nHit Points 22", encoding="utf-8"
    )
    (pasta / "02-prelude.md").write_text(
        "# Capítulo 2: Prelude\n\n## Cenário público\n\n```text\nVocês chegam.\n```\n\n"
        "## Orientação privada do mestre\n\n```text\nSegredo.\n```\n",
        encoding="utf-8",
    )
    livro = Livro(pasta)
    assert "[página 2]" in livro.buscar("baaz draconian armor")
    assert "Nada encontrado" in livro.buscar("kender")
    aventuras = listar_aventuras(tmp_path)
    assert aventuras[0]["pesquisavel"] is True
    assert aventuras[0]["capitulos"][0] == {
        "arquivo": "02-prelude.md",
        "titulo": "Capítulo 2: Prelude",
        "cenario": "Vocês chegam.",
        "orientacao": "Segredo.",
    }
