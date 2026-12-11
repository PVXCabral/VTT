"""Estado de uma mesa: jogadores, fichas, criaturas, combate, diário e conversa com o mestre."""

from __future__ import annotations

import json
import secrets
import tempfile
import time
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from .ficha import Criatura, Ficha, identificador

ALFABETO_CODIGO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MAX_LOG = 600


def novo_codigo() -> str:
    return "".join(secrets.choice(ALFABETO_CODIGO) for _ in range(8))


def novo_token() -> str:
    return secrets.token_urlsafe(24)


class Jogador(BaseModel):
    id: str
    nome: str
    token: str
    anfitriao: bool = False
    personagem_id: str | None = None


class Participante(BaseModel):
    id: str
    iniciativa: int


class Combate(BaseModel):
    ordem: list[Participante] = Field(default_factory=list)
    rodada: int = 1


class Nota(BaseModel):
    texto: str
    secreta: bool = False
    rodada: int = 0


class Uso(BaseModel):
    entrada: int = 0
    saida: int = 0
    cache_leitura: int = 0
    cache_escrita: int = 0
    custo_usd: float = 0.0
    chamadas: int = 0


class Sala(BaseModel):
    codigo: str
    titulo: str
    cenario: str = ""
    orientacao: str = ""
    orientacao_enviada: bool = False
    aventura: str | None = None
    criada_em: float = Field(default_factory=time.time)
    fase: Literal["preparacao", "jogo"] = "preparacao"
    jogadores: dict[str, Jogador] = Field(default_factory=dict)
    fichas: dict[str, Ficha] = Field(default_factory=dict)
    fichas_alteradas: list[str] = Field(default_factory=list)
    criaturas: dict[str, Criatura] = Field(default_factory=dict)
    combate: Combate | None = None
    diario: list[Nota] = Field(default_factory=list)
    log: list[dict[str, Any]] = Field(default_factory=list)
    acoes: dict[str, str] = Field(default_factory=dict)  # jogador_id -> ação desta rodada
    rodada: int = 0
    mensagens: list[dict[str, Any]] = Field(default_factory=list)  # conversa com a API
    entrada_pendente: str | None = None  # rodada que falhou e pode ser repetida
    uso: Uso = Field(default_factory=Uso)

    # ---- jogadores e fichas ----

    def adicionar_jogador(self, nome: str, anfitriao: bool = False) -> Jogador:
        base = identificador(nome)
        jogador_id = base
        n = 2
        while jogador_id in self.jogadores:
            jogador_id = f"{base}-{n}"
            n += 1
        jogador = Jogador(id=jogador_id, nome=nome, token=novo_token(), anfitriao=anfitriao)
        self.jogadores[jogador_id] = jogador
        return jogador

    def jogador_por_token(self, token: str) -> Jogador | None:
        for jogador in self.jogadores.values():
            if secrets.compare_digest(jogador.token, token):
                return jogador
        return None

    def salvar_ficha(self, jogador: Jogador, ficha: Ficha) -> str:
        if jogador.personagem_id and jogador.personagem_id in self.fichas:
            personagem_id = jogador.personagem_id
        else:
            base = identificador(ficha.nome)
            personagem_id = base
            n = 2
            while personagem_id in self.fichas or personagem_id in self.criaturas:
                personagem_id = f"{base}-{n}"
                n += 1
            jogador.personagem_id = personagem_id
        self.fichas[personagem_id] = ficha
        if self.fase == "jogo" and personagem_id not in self.fichas_alteradas:
            self.fichas_alteradas.append(personagem_id)
        return personagem_id

    def dono_da_ficha(self, personagem_id: str) -> Jogador | None:
        for jogador in self.jogadores.values():
            if jogador.personagem_id == personagem_id:
                return jogador
        return None

    def entidade(self, entidade_id: str) -> Ficha | Criatura:
        if entidade_id in self.fichas:
            return self.fichas[entidade_id]
        if entidade_id in self.criaturas:
            return self.criaturas[entidade_id]
        ids = ", ".join([*self.fichas, *self.criaturas]) or "nenhum"
        raise KeyError(f"id '{entidade_id}' não existe. Ids válidos: {ids}")

    def nome_de(self, entidade_id: str) -> str:
        try:
            return self.entidade(entidade_id).nome
        except KeyError:
            return entidade_id

    def novo_id_criatura(self, nome: str) -> str:
        base = identificador(nome)
        n = 1
        while f"{base}-{n}" in self.criaturas or f"{base}-{n}" in self.fichas:
            n += 1
        return f"{base}-{n}"

    # ---- log público ----

    def registrar(self, tipo: str, **dados: Any) -> dict[str, Any]:
        evento = {"tipo": tipo, "t": time.time(), **dados}
        self.log.append(evento)
        del self.log[:-MAX_LOG]
        return evento

    # ---- visões ----

    def resumo_para_ia(self) -> str:
        linhas = ["Grupo:"]
        for personagem_id, ficha in self.fichas.items():
            dono = self.dono_da_ficha(personagem_id)
            jogador = f" (jogador: {dono.nome})" if dono else ""
            linhas.append(f"- {ficha.nome} [{personagem_id}]{jogador}: {ficha.resumo()}")
        vivos = [c for c in self.criaturas.values() if c.pv_atual > 0]
        if vivos:
            linhas.append("Criaturas em cena:")
            linhas.extend(f"- {c.resumo()}" for c in vivos)
        if self.combate:
            ordem = ", ".join(
                f"{self.nome_de(p.id)} [{p.id}] {p.iniciativa}" for p in self.combate.ordem
            )
            linhas.append(f"Combate, rodada {self.combate.rodada}. Iniciativa: {ordem}")
        return "\n".join(linhas)

    def visao_publica(self, jogador: Jogador | None) -> dict[str, Any]:
        """O que um jogador pode ver: sem orientação privada, PV de inimigos nem notas secretas."""
        anfitriao = bool(jogador and jogador.anfitriao)
        return {
            "codigo": self.codigo,
            "titulo": self.titulo,
            "cenario": self.cenario,
            "fase": self.fase,
            "rodada": self.rodada,
            "eu": jogador.id if jogador else None,
            "anfitriao": anfitriao,
            "orientacao": self.orientacao if anfitriao else None,
            "jogadores": [
                {
                    "id": j.id,
                    "nome": j.nome,
                    "anfitriao": j.anfitriao,
                    "personagem_id": j.personagem_id,
                    "enviou_acao": j.id in self.acoes,
                }
                for j in self.jogadores.values()
            ],
            "fichas": {
                pid: {
                    **ficha.model_dump(),
                    "derivados": derivados(ficha),
                }
                for pid, ficha in self.fichas.items()
            },
            "criaturas": [
                {
                    "id": c.id,
                    "nome": c.nome,
                    "estado": c.estado_visivel,
                    "condicoes": c.condicoes,
                    "aliado": c.aliado,
                }
                for c in self.criaturas.values()
            ],
            "combate": (
                {
                    "rodada": self.combate.rodada,
                    "ordem": [
                        {"id": p.id, "nome": self.nome_de(p.id), "iniciativa": p.iniciativa}
                        for p in self.combate.ordem
                    ],
                }
                if self.combate
                else None
            ),
            "diario": [n.texto for n in self.diario if not n.secreta],
            "uso": self.uso.model_dump() if anfitriao else None,
            "pode_repetir": anfitriao and self.entrada_pendente is not None,
        }


def derivados(ficha: Ficha) -> dict[str, Any]:
    from .ficha import ATRIBUTOS, PERICIAS

    return {
        "proficiencia": ficha.proficiencia,
        "modificadores": {a: ficha.mod(a) for a in ATRIBUTOS},
        "salvaguardas": {a: ficha.bonus_salvaguarda(a) for a in ATRIBUTOS},
        "pericias": {p: ficha.bonus_pericia(p) for p in PERICIAS},
        "ataques": [
            {"nome": a.nome, "bonus": ficha.bonus_ataque(a), "dano": ficha.dano_ataque(a)}
            for a in ficha.ataques
        ],
        "iniciativa": ficha.iniciativa,
        "cd_magia": ficha.cd_magia,
        "ataque_magia": ficha.ataque_magia,
        "percepcao_passiva": ficha.percepcao_passiva,
    }


class Arquivo:
    """Guarda cada mesa num JSON em disco, para sobreviver a reinícios."""

    def __init__(self, pasta: Path) -> None:
        self.pasta = pasta
        self.pasta.mkdir(parents=True, exist_ok=True)

    def caminho(self, codigo: str) -> Path:
        if not codigo.isalnum():
            raise ValueError("código inválido")
        return self.pasta / f"{codigo}.json"

    def salvar(self, sala: Sala) -> None:
        """Grava num arquivo temporário próprio e troca de uma vez (nunca deixa JSON pela metade)."""
        destino = self.caminho(sala.codigo)
        conteudo = json.dumps(sala.model_dump(mode="json"), ensure_ascii=False)
        with tempfile.NamedTemporaryFile(
            "w",
            encoding="utf-8",
            dir=self.pasta,
            prefix=f".{sala.codigo}-",
            suffix=".tmp",
            delete=False,
        ) as arquivo:
            arquivo.write(conteudo)
        Path(arquivo.name).replace(destino)

    def carregar(self, codigo: str) -> Sala | None:
        caminho = self.caminho(codigo)
        if not caminho.exists():
            return None
        return Sala.model_validate_json(caminho.read_text(encoding="utf-8"))
