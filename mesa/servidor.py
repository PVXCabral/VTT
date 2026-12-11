"""Servidor web: páginas, API de salas e o WebSocket de cada mesa."""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
from pathlib import Path
from typing import Any

import anthropic
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from . import dados
from .config import Config
from .ferramentas import Executor
from .ficha import Ficha
from .livro import Livro, listar_aventuras
from .mestre import Mestre, Recusa, entrada_abertura, entrada_rodada
from .mestre_simulado import MestreSimulado
from .sala import Arquivo, Jogador, Sala, novo_codigo

log = logging.getLogger("mesa")
ESTATICOS = Path(__file__).resolve().parent.parent / "static"
MAX_ACAO = 2000
MAX_CHAT = 500


class Mesa:
    """Uma sala carregada na memória, com suas conexões."""

    def __init__(self, sala: Sala, app_estado: "Estado") -> None:
        self.sala = sala
        self.estado = app_estado
        self.conexoes: dict[str, set[WebSocket]] = {}
        self.trava = asyncio.Lock()
        self.ocupada = False
        self.rolagens: dict[str, tuple[str, asyncio.Future]] = {}
        self.nova_orientacao: str | None = None
        livro = None
        if sala.aventura:
            pasta = app_estado.config.pasta_aventuras / sala.aventura
            try:
                livro = Livro(pasta)
            except FileNotFoundError:
                log.warning("livro da aventura %s não encontrado", sala.aventura)
        self.executor = Executor(sala, self, livro)

    # ---- canal usado pelas ferramentas ----

    async def publicar(self, evento: dict[str, Any]) -> None:
        await self.enviar_todos({"tipo": "evento", "evento": evento})
        await self.enviar_estado()

    async def pedir_rolagem(self, jogador_id: str, descricao: str) -> None:
        if not self.conexoes.get(jogador_id):
            return  # jogador fora da mesa: o servidor rola por ele
        pedido = secrets.token_hex(6)
        futuro = asyncio.get_running_loop().create_future()
        self.rolagens[pedido] = (jogador_id, futuro)
        segundos = self.estado.config.segundos_para_rolar
        await self.enviar(
            jogador_id,
            {"tipo": "pedido_rolagem", "id": pedido, "descricao": descricao, "segundos": segundos},
        )
        try:
            await asyncio.wait_for(futuro, timeout=segundos)
        except asyncio.TimeoutError:
            pass
        finally:
            self.rolagens.pop(pedido, None)
            await self.enviar(jogador_id, {"tipo": "rolagem_fechada", "id": pedido})

    # ---- envio ----

    async def enviar(self, jogador_id: str, mensagem: dict[str, Any]) -> None:
        texto = json.dumps(mensagem, ensure_ascii=False)
        for ws in list(self.conexoes.get(jogador_id, ())):
            try:
                await ws.send_text(texto)
            except Exception:  # conexão caiu no meio do envio
                self.conexoes[jogador_id].discard(ws)

    async def enviar_todos(self, mensagem: dict[str, Any]) -> None:
        for jogador_id in list(self.conexoes):
            await self.enviar(jogador_id, mensagem)

    async def enviar_estado(self) -> None:
        for jogador_id in list(self.conexoes):
            jogador = self.sala.jogadores.get(jogador_id)
            visao = self.sala.visao_publica(jogador)
            visao["mestre_ocupado"] = self.ocupada
            visao["online"] = [j for j, c in self.conexoes.items() if c]
            visao["mestre_simulado"] = self.estado.config.mestre == "simulado"
            await self.enviar(jogador_id, {"tipo": "estado", "estado": visao})

    def salvar(self) -> None:
        self.estado.arquivo.salvar(self.sala)

    # ---- rodadas ----

    def todos_agiram(self) -> bool:
        com_personagem = [j for j in self.sala.jogadores.values() if j.personagem_id]
        presentes = [j for j in com_personagem if self.conexoes.get(j.id)]
        return bool(presentes) and all(j.id in self.sala.acoes for j in presentes)

    async def rodar(self, tipo: str) -> None:
        """tipo: 'abertura', 'rodada' ou 'repetir'."""
        if self.ocupada:
            return
        async with self.trava:
            self.ocupada = True
            await self.enviar_estado()
            sala = self.sala
            if tipo == "abertura":
                entrada: str | None = entrada_abertura(sala)
            elif tipo == "rodada":
                entrada = entrada_rodada(sala, self.nova_orientacao)
            else:
                entrada = None
            await self.enviar_todos({"tipo": "narracao_inicio"})

            async def ao_narrar(pedaco: str) -> None:
                await self.enviar_todos({"tipo": "narracao_parcial", "texto": pedaco})

            try:
                narracao = await self.estado.mestre.conduzir(
                    sala, self.executor, ao_narrar, entrada
                )
            except Recusa:
                sala.acoes.clear()
                sala.entrada_pendente = None
                await self.publicar(
                    sala.registrar(
                        "sistema",
                        texto="O mestre não quis narrar esta rodada. Reformulem as ações.",
                    )
                )
            except (anthropic.APIError, RuntimeError) as exc:
                log.exception("falha do mestre")
                sala.acoes.clear()
                sala.entrada_pendente = "pendente"
                detalhe = type(exc).__name__
                await self.publicar(
                    sala.registrar(
                        "sistema",
                        texto=f"O mestre falhou ({detalhe}). O anfitrião pode repetir a rodada.",
                    )
                )
            else:
                sala.registrar("narracao", texto=narracao)
                sala.entrada_pendente = None
                sala.acoes.clear()
                sala.fichas_alteradas.clear()
                self.nova_orientacao = None
                if tipo == "abertura":
                    sala.fase = "jogo"
                sala.rodada += 1
                if sala.combate and tipo != "abertura":
                    sala.combate.rodada += 1
            finally:
                self.ocupada = False
                await self.enviar_todos({"tipo": "narracao_fim"})
                self.salvar()
                await self.enviar_estado()


class Estado:
    def __init__(self, config: Config) -> None:
        self.config = config
        self.arquivo = Arquivo(config.pasta_dados / "salas")
        self.mesas: dict[str, Mesa] = {}
        self.mestre = MestreSimulado() if config.mestre == "simulado" else Mestre(config)

    def mesa(self, codigo: str) -> Mesa:
        codigo = codigo.strip().upper()
        if codigo not in self.mesas:
            try:
                sala = self.arquivo.carregar(codigo)
            except ValueError:
                sala = None
            if sala is None:
                raise HTTPException(404, "Mesa não encontrada")
            self.mesas[codigo] = Mesa(sala, self)
        return self.mesas[codigo]

    def checar_chave(self, chave: str) -> None:
        if not secrets.compare_digest(chave.encode(), self.config.chave_anfitriao.encode()):
            raise HTTPException(403, "Chave do anfitrião incorreta")


class PedidoAventuras(BaseModel):
    chave: str = Field(max_length=200)


class NovaSala(BaseModel):
    chave: str = Field(max_length=200)
    nome: str = Field(min_length=1, max_length=40)
    titulo: str = Field(min_length=1, max_length=100)
    cenario: str = Field(default="", max_length=12_000)
    orientacao: str = Field(default="", max_length=20_000)
    aventura: str | None = Field(default=None, max_length=100)


class Entrada(BaseModel):
    codigo: str = Field(min_length=4, max_length=12)
    nome: str = Field(min_length=1, max_length=40)


def criar_app(config: Config) -> FastAPI:
    estado = Estado(config)
    app = FastAPI(title="Mesa de D&D", docs_url=None, redoc_url=None)
    app.state.estado = estado
    app.mount("/static", StaticFiles(directory=ESTATICOS), name="static")

    @app.get("/")
    async def inicio() -> FileResponse:
        return FileResponse(ESTATICOS / "index.html")

    @app.post("/api/aventuras")
    async def aventuras(pedido: PedidoAventuras) -> list[dict]:
        estado.checar_chave(pedido.chave)
        return listar_aventuras(config.pasta_aventuras)

    @app.post("/api/salas")
    async def criar_sala(pedido: NovaSala) -> dict:
        estado.checar_chave(pedido.chave)
        if pedido.aventura:
            nomes = {a["nome"] for a in listar_aventuras(config.pasta_aventuras)}
            if pedido.aventura not in nomes:
                raise HTTPException(400, "Aventura não encontrada")
        codigo = novo_codigo()
        sala = Sala(
            codigo=codigo,
            titulo=pedido.titulo,
            cenario=pedido.cenario,
            orientacao=pedido.orientacao,
            aventura=pedido.aventura,
        )
        anfitriao = sala.adicionar_jogador(pedido.nome, anfitriao=True)
        estado.arquivo.salvar(sala)
        return {"codigo": codigo, "token": anfitriao.token}

    @app.post("/api/entrar")
    async def entrar(pedido: Entrada) -> dict:
        mesa = estado.mesa(pedido.codigo)
        if len(mesa.sala.jogadores) >= 12:
            raise HTTPException(400, "Mesa cheia")
        jogador = mesa.sala.adicionar_jogador(pedido.nome)
        mesa.salvar()
        await mesa.enviar_estado()
        return {"codigo": mesa.sala.codigo, "token": jogador.token}

    @app.websocket("/ws")
    async def conexao(ws: WebSocket, codigo: str, token: str) -> None:
        try:
            mesa = estado.mesa(codigo)
        except HTTPException:
            await ws.close(code=4404)
            return
        jogador = mesa.sala.jogador_por_token(token)
        if jogador is None:
            await ws.close(code=4403)
            return
        await ws.accept()
        mesa.conexoes.setdefault(jogador.id, set()).add(ws)
        await ws.send_text(
            json.dumps({"tipo": "log", "eventos": mesa.sala.log[-200:]}, ensure_ascii=False)
        )
        await mesa.enviar_estado()
        try:
            while True:
                bruto = await ws.receive_text()
                if len(bruto) > 64_000:
                    continue
                try:
                    mensagem = json.loads(bruto)
                    await tratar(mesa, jogador, mensagem)
                except (ValueError, ValidationError, KeyError, TypeError) as exc:
                    await mesa.enviar(jogador.id, {"tipo": "erro", "texto": erro_legivel(exc)})
        except WebSocketDisconnect:
            pass
        finally:
            mesa.conexoes.get(jogador.id, set()).discard(ws)
            await mesa.enviar_estado()

    return app


def erro_legivel(exc: Exception) -> str:
    if isinstance(exc, ValidationError):
        primeiro = exc.errors(include_url=False)[0]
        campo = ".".join(str(p) for p in primeiro.get("loc", ()))
        return f"Ficha inválida em '{campo}': {primeiro.get('msg')}"
    return str(exc.args[0] if exc.args else exc)


async def tratar(mesa: Mesa, jogador: Jogador, mensagem: dict[str, Any]) -> None:
    sala = mesa.sala
    tipo = mensagem.get("tipo")

    if tipo == "salvar_ficha":
        ficha = Ficha.model_validate(mensagem["ficha"])
        alvo_id = mensagem.get("personagem_id")
        dono = jogador
        if alvo_id and alvo_id != jogador.personagem_id:
            if not jogador.anfitriao:
                raise ValueError("Só o anfitrião edita a ficha de outro jogador")
            dono = sala.dono_da_ficha(alvo_id)
            if dono is None:
                raise ValueError("Ficha não encontrada")
        sala.salvar_ficha(dono, ficha)
        mesa.salvar()
        await mesa.enviar(jogador.id, {"tipo": "aviso", "texto": "Ficha salva."})
        await mesa.enviar_estado()

    elif tipo == "acao":
        texto = str(mensagem.get("texto", "")).strip()[:MAX_ACAO]
        if sala.fase != "jogo":
            raise ValueError("A aventura ainda não começou")
        if not jogador.personagem_id:
            raise ValueError("Crie sua ficha antes de agir")
        if not texto:
            raise ValueError("Escreva a ação do seu personagem")
        sala.acoes[jogador.id] = texto
        ficha = sala.fichas[jogador.personagem_id]
        await mesa.publicar(
            sala.registrar("acao", quem=ficha.nome, jogador=jogador.nome, texto=texto)
        )
        mesa.salvar()
        if mesa.todos_agiram() and not mesa.ocupada:
            asyncio.create_task(mesa.rodar("rodada"))

    elif tipo == "retirar_acao":
        sala.acoes.pop(jogador.id, None)
        await mesa.enviar_estado()

    elif tipo == "chat":
        texto = str(mensagem.get("texto", "")).strip()[:MAX_CHAT]
        if texto:
            await mesa.publicar(sala.registrar("chat", quem=jogador.nome, texto=texto))
            mesa.salvar()

    elif tipo == "rolar":
        expressao = str(mensagem.get("expressao", ""))[:40]
        rolagem = dados.rolar(expressao)
        await mesa.publicar(
            sala.registrar(
                "rolagem_livre",
                quem=jogador.nome,
                expressao=rolagem.expressao,
                detalhe=rolagem.detalhe(),
                total=rolagem.total,
                motivo=str(mensagem.get("motivo", ""))[:100],
            )
        )

    elif tipo == "responder_rolagem":
        pedido = mesa.rolagens.get(str(mensagem.get("id")))
        if pedido and pedido[0] == jogador.id and not pedido[1].done():
            pedido[1].set_result(True)

    elif tipo in ("comecar", "resolver", "repetir", "orientacao"):
        if not jogador.anfitriao:
            raise ValueError("Só o anfitrião pode fazer isso")
        if tipo == "comecar":
            if sala.fase != "preparacao":
                raise ValueError("A aventura já começou")
            if not sala.fichas:
                raise ValueError("Ninguém tem ficha ainda")
            asyncio.create_task(mesa.rodar("abertura"))
        elif tipo == "resolver":
            if sala.fase != "jogo":
                raise ValueError("A aventura ainda não começou")
            asyncio.create_task(mesa.rodar("rodada"))
        elif tipo == "repetir":
            if sala.entrada_pendente is None:
                raise ValueError("Não há rodada para repetir")
            asyncio.create_task(mesa.rodar("repetir"))
        else:
            texto = str(mensagem.get("texto", ""))[:20_000]
            sala.orientacao = texto
            mesa.nova_orientacao = texto
            mesa.salvar()
            await mesa.enviar(jogador.id, {"tipo": "aviso", "texto": "Orientação atualizada."})
            await mesa.enviar_estado()
    else:
        raise ValueError(f"mensagem desconhecida: {tipo}")


def main() -> None:
    import uvicorn

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    config = Config.do_ambiente()
    print(
        f"Mestre: {config.mestre}"
        + (f" ({config.modelo}, esforço {config.esforco})" if config.mestre == "claude" else "")
    )
    if config.mestre == "simulado":
        print(
            "  Sem credenciais do Claude: usando o mestre simulado. Rode `ant auth login` ou defina ANTHROPIC_API_KEY."
        )
    print()
    print(f"  Chave do anfitrião: {config.chave_anfitriao}")
    if config.chave_gerada:
        print(f"  (guardada em {config.pasta_dados / 'chave_anfitriao.txt'})")
    print(f"  Abra no navegador: http://{config.host}:{config.porta}")
    print("  Para fechar a mesa, feche esta janela (ou aperte Ctrl+C).")
    print()
    uvicorn.run(criar_app(config), host=config.host, port=config.porta, log_level="warning")


if __name__ == "__main__":
    main()
