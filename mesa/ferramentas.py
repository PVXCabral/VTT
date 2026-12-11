"""Ferramentas que o mestre IA chama para mexer no jogo.

A IA nunca inventa um número: ela pede um teste, um ataque ou um dano, e o
servidor rola com os valores das fichas, aplica o resultado e devolve o que
aconteceu. Cada ferramenta tem um modelo Pydantic que valida a entrada antes
de qualquer efeito.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from . import dados, regras
from .ficha import CONDICOES, AtaqueCriatura, Criatura, Ficha, normalizar
from .sala import Combate, Nota, Participante, Sala

_Entrada = ConfigDict(extra="forbid")
Vantagem = Literal["normal", "vantagem", "desvantagem"]


class Canal(Protocol):
    """Como as ferramentas falam com a mesa (implementado pelo servidor)."""

    async def publicar(self, evento: dict[str, Any]) -> None: ...

    async def pedir_rolagem(self, jogador_id: str, descricao: str) -> None:
        """Mostra o botão de rolar ao jogador e espera o clique (ou o tempo acabar)."""


class Livro(Protocol):
    def buscar(self, consulta: str) -> str: ...


# ---------- entradas ----------


class PedirTeste(BaseModel):
    """Pede um teste de perícia, de atributo ou uma salvaguarda a um ou mais alvos.
    Jogadores rolam o próprio d20; criaturas rolam automaticamente."""

    model_config = _Entrada
    alvos: list[str] = Field(
        min_length=1, max_length=12, description="ids de personagens ou criaturas"
    )
    tipo: Literal["pericia", "atributo", "salvaguarda"]
    nome: str = Field(description="Perícia (ex.: Furtividade) ou atributo (ex.: Destreza)")
    cd: int = Field(ge=1, le=40, description="Classe de Dificuldade")
    vantagem: Vantagem = "normal"
    cd_secreta: bool = Field(default=True, description="Esconde a CD dos jogadores")
    motivo: str = Field(default="", max_length=200)


class Atacar(BaseModel):
    """Faz um ataque com um ataque da ficha ou da criatura contra a CA do alvo.
    No acerto, rola e aplica o dano (dobra os dados no crítico)."""

    model_config = _Entrada
    atacante: str
    alvo: str
    ataque: str = Field(description="Nome do ataque como está na ficha/criatura")
    vantagem: Vantagem = "normal"
    motivo: str = Field(default="", max_length=200)


class CausarDano(BaseModel):
    """Rola uma vez e aplica dano a vários alvos (magias em área, armadilhas, quedas)."""

    model_config = _Entrada
    alvos: list[str] = Field(min_length=1, max_length=20)
    expressao: str = Field(description="Dados ou valor fixo, ex.: 8d6 ou 5")
    tipo_dano: str = ""
    metade_para: list[str] = Field(
        default_factory=list, description="Alvos que sofrem metade (ex.: passaram na salvaguarda)"
    )
    critico: bool = False
    motivo: str = Field(default="", max_length=200)


class Curar(BaseModel):
    """Restaura PV (ou concede PV temporários)."""

    model_config = _Entrada
    alvo: str
    expressao: str = Field(description="Ex.: 1d8+3 ou 10")
    temporarios: bool = False
    motivo: str = Field(default="", max_length=200)


class Rolar(BaseModel):
    """Rolagem livre (tabelas aleatórias, recarga de sopro, dano improvisado sem alvo)."""

    model_config = _Entrada
    expressao: str
    motivo: str = Field(default="", max_length=200)
    secreta: bool = Field(default=False, description="Só o mestre vê o resultado")


class NovaCriatura(BaseModel):
    model_config = _Entrada
    nome: str = Field(min_length=1, max_length=60)
    quantidade: int = Field(default=1, ge=1, le=20)
    ca: int = Field(ge=0, le=40)
    pv: int = Field(ge=1, le=9999)
    modificadores: dict[Literal["for", "des", "con", "int", "sab", "car"], int] = Field(
        default_factory=dict
    )
    salvaguardas: dict[Literal["for", "des", "con", "int", "sab", "car"], int] = Field(
        default_factory=dict, description="Só as que diferem do modificador"
    )
    bonus_iniciativa: int = 0
    ataques: list[AtaqueCriatura] = Field(default_factory=list, max_length=8)
    notas: str = Field(default="", max_length=1000, description="Traços e ações especiais")
    aliado: bool = False


class CriarCriaturas(BaseModel):
    """Coloca criaturas em cena com a ficha de estatísticas (use os valores da aventura)."""

    model_config = _Entrada
    criaturas: list[NovaCriatura] = Field(min_length=1, max_length=10)


class IniciarCombate(BaseModel):
    """Rola iniciativa e define a ordem. Sem participantes, entram todos os
    personagens e todas as criaturas em cena."""

    model_config = _Entrada
    participantes: list[str] = Field(default_factory=list)


class EncerrarCombate(BaseModel):
    """Termina o combate e tira de cena as criaturas derrotadas."""

    model_config = _Entrada


class AlterarCondicao(BaseModel):
    """Liga ou desliga uma condição. 'exaustão' sobe ou desce um nível."""

    model_config = _Entrada
    alvo: str
    condicao: str
    ativa: bool


class UsarRecurso(BaseModel):
    """Gasta um espaço de magia (espaco_1 a espaco_9) ou um recurso da ficha.
    Devolve erro se não houver disponível."""

    model_config = _Entrada
    personagem: str
    recurso: str
    quantidade: int = Field(default=1, ge=1, le=10)


class Descanso(BaseModel):
    """Descanso curto ou longo para os personagens indicados (vazio = todos)."""

    model_config = _Entrada
    tipo: Literal["curto", "longo"]
    personagens: list[str] = Field(default_factory=list)
    dados_de_vida: int = Field(
        default=0, ge=0, le=20, description="Dados de vida que cada um gasta no descanso curto"
    )


class SalvaguardaMorte(BaseModel):
    """Salvaguarda contra a morte de um personagem com 0 PV, no turno dele."""

    model_config = _Entrada
    personagem: str


class Inventario(BaseModel):
    """Adiciona ou remove itens e moedas da ficha."""

    model_config = _Entrada
    personagem: str
    adicionar: list[str] = Field(default_factory=list)
    remover: list[str] = Field(default_factory=list)
    moedas: dict[Literal["pc", "pp", "pe", "po", "pl"], int] = Field(
        default_factory=dict, description="Variação, ex.: {'po': 25} ou {'pp': -3}"
    )


class Anotar(BaseModel):
    """Registra um fato no diário da campanha. Secreto = só o mestre lê."""

    model_config = _Entrada
    texto: str = Field(min_length=1, max_length=1000)
    secreta: bool = False


class ConsultarFicha(BaseModel):
    """Lê a ficha completa (características, magias, inventário) de um personagem ou criatura."""

    model_config = _Entrada
    id: str


class ConsultarLivro(BaseModel):
    """Busca no texto do livro da aventura (blocos de estatística, NPCs, locais, eventos)."""

    model_config = _Entrada
    consulta: str = Field(min_length=2, max_length=200)


FERRAMENTAS: dict[str, type[BaseModel]] = {
    "pedir_teste": PedirTeste,
    "atacar": Atacar,
    "causar_dano": CausarDano,
    "curar": Curar,
    "rolar": Rolar,
    "criar_criaturas": CriarCriaturas,
    "iniciar_combate": IniciarCombate,
    "encerrar_combate": EncerrarCombate,
    "alterar_condicao": AlterarCondicao,
    "usar_recurso": UsarRecurso,
    "descanso": Descanso,
    "salvaguarda_morte": SalvaguardaMorte,
    "inventario": Inventario,
    "anotar": Anotar,
    "consultar_ficha": ConsultarFicha,
    "consultar_livro": ConsultarLivro,
}


def definicoes(com_livro: bool, streaming: bool = True) -> list[dict[str, Any]]:
    """Definições para a API, sempre na mesma ordem (o cache de prompt depende disso)."""
    lista = []
    for nome, modelo in FERRAMENTAS.items():
        if nome == "consultar_livro" and not com_livro:
            continue
        schema = modelo.model_json_schema()
        schema.pop("title", None)
        descricao = " ".join((modelo.__doc__ or "").split())
        schema.pop("description", None)
        definicao = {"name": nome, "description": descricao, "input_schema": schema}
        if streaming:
            definicao["eager_input_streaming"] = True
        lista.append(definicao)
    return lista


# ---------- execução ----------


class Executor:
    def __init__(self, sala: Sala, canal: Canal, livro: Livro | None = None) -> None:
        self.sala = sala
        self.canal = canal
        self.livro = livro

    async def executar(self, nome: str, entrada: Any) -> tuple[str, bool]:
        """Valida e roda uma ferramenta. Devolve (resultado em JSON, é_erro)."""
        modelo = FERRAMENTAS.get(nome)
        if modelo is None or (nome == "consultar_livro" and self.livro is None):
            return json.dumps({"erro": f"ferramenta desconhecida: {nome}"}), True
        try:
            dados_validos = modelo.model_validate(entrada)
        except ValidationError as exc:
            return (
                json.dumps(
                    {"erro": "entrada inválida", "detalhes": exc.errors(include_url=False)},
                    ensure_ascii=False,
                    default=str,
                ),
                True,
            )
        try:
            resultado = await getattr(self, nome)(dados_validos)
        except (regras.ErroRegra, dados.ExpressaoInvalida, KeyError, ValueError) as exc:
            mensagem = exc.args[0] if exc.args else str(exc)
            return json.dumps({"erro": mensagem}, ensure_ascii=False), True
        return json.dumps(resultado, ensure_ascii=False, default=str), False

    # ---- auxiliares ----

    def _ficha(self, personagem_id: str) -> Ficha:
        if personagem_id not in self.sala.fichas:
            raise KeyError(
                f"'{personagem_id}' não é um personagem. Personagens: "
                + (", ".join(self.sala.fichas) or "nenhum")
            )
        return self.sala.fichas[personagem_id]

    async def _jogador_rola(self, entidade_id: str, descricao: str) -> None:
        dono = self.sala.dono_da_ficha(entidade_id)
        if dono is not None:
            await self.canal.pedir_rolagem(dono.id, descricao)

    async def _publicar(self, tipo: str, **campos: Any) -> None:
        await self.canal.publicar(self.sala.registrar(tipo, **campos))

    # ---- ferramentas ----

    async def pedir_teste(self, e: PedirTeste) -> dict:
        descricao = regras.nome_do_teste(e.tipo, e.nome)
        for alvo in e.alvos:
            self.sala.entidade(alvo)  # erro claro antes de pedir qualquer rolagem

        async def um(alvo: str) -> dict:
            entidade = self.sala.entidade(alvo)
            texto = descricao[0].upper() + descricao[1:]
            if e.vantagem != "normal":
                texto += f" com {e.vantagem}"
            bonus = regras.bonus_do_teste(entidade, e.tipo, e.nome)
            await self._jogador_rola(alvo, f"{texto} ({bonus:+d})")
            resultado = regras.teste(entidade, alvo, e.tipo, e.nome, e.cd, e.vantagem)
            await self._publicar(
                "rolagem",
                quem=entidade.nome,
                descricao=texto,
                dados=resultado.dados,
                bonus=resultado.bonus,
                total=resultado.total,
                cd=None if e.cd_secreta else e.cd,
                sucesso=resultado.sucesso,
                motivo=e.motivo,
            )
            return resultado.para_ia()

        return {"resultados": list(await asyncio.gather(*(um(a) for a in e.alvos)))}

    async def atacar(self, e: Atacar) -> dict:
        atacante = self.sala.entidade(e.atacante)
        alvo = self.sala.entidade(e.alvo)
        ataque = regras.encontrar_ataque(atacante, e.ataque)
        if isinstance(atacante, Ficha):
            bonus = atacante.bonus_ataque(ataque) - 2 * atacante.exaustao
            await self._jogador_rola(
                e.atacante, f"Ataque: {ataque.nome} contra {alvo.nome} ({bonus:+d})"
            )
        resultado = regras.atacar(atacante, e.atacante, alvo, e.alvo, e.ataque, e.vantagem)
        await self._publicar(
            "ataque",
            quem=atacante.nome,
            alvo=alvo.nome,
            ataque=resultado.ataque,
            dados=resultado.dados,
            bonus=resultado.bonus,
            total=resultado.total,
            acertou=resultado.acertou,
            critico=resultado.critico,
            dano=resultado.dano.total if resultado.dano else None,
            detalhe_dano=resultado.dano.detalhe() if resultado.dano else None,
            efeito=resultado.efeito,
        )
        return resultado.para_ia()

    async def causar_dano(self, e: CausarDano) -> dict:
        for alvo in [*e.alvos, *e.metade_para]:
            self.sala.entidade(alvo)
        rolagem = dados.rolar(e.expressao, critico=e.critico)
        efeitos = []
        for alvo_id in e.alvos:
            valor = rolagem.total // 2 if alvo_id in e.metade_para else rolagem.total
            efeito = regras.aplicar_dano(self.sala.entidade(alvo_id), max(0, valor), e.critico)
            efeitos.append({"alvo": alvo_id, "dano": valor, "efeito": efeito})
        await self._publicar(
            "dano",
            alvos=[
                {"nome": self.sala.nome_de(x["alvo"]), "dano": x["dano"], "efeito": x["efeito"]}
                for x in efeitos
            ],
            detalhe=rolagem.detalhe(),
            total=rolagem.total,
            tipo_dano=e.tipo_dano,
            motivo=e.motivo,
        )
        return {"rolagem": rolagem.total, "detalhe": rolagem.detalhe(), "alvos": efeitos}

    async def curar(self, e: Curar) -> dict:
        alvo = self.sala.entidade(e.alvo)
        rolagem = dados.rolar(e.expressao)
        valor = max(0, rolagem.total)
        if e.temporarios:
            if not isinstance(alvo, Ficha):
                raise regras.ErroRegra("PV temporários só em personagens")
            alvo.pv_temp = max(alvo.pv_temp, valor)  # PV temporários não se somam
            efeito = f"{alvo.pv_temp} PV temporários"
        else:
            efeito = regras.curar(alvo, valor)
        await self._publicar(
            "cura",
            quem=alvo.nome,
            valor=valor,
            detalhe=rolagem.detalhe(),
            temporarios=e.temporarios,
            efeito=efeito,
            motivo=e.motivo,
        )
        return {"alvo": e.alvo, "valor": valor, "pv_atual": alvo.pv_atual, "efeito": efeito}

    async def rolar(self, e: Rolar) -> dict:
        rolagem = dados.rolar(e.expressao)
        if not e.secreta:
            await self._publicar(
                "rolagem_livre",
                quem="Mestre",
                expressao=e.expressao,
                detalhe=rolagem.detalhe(),
                total=rolagem.total,
                motivo=e.motivo,
            )
        return {"total": rolagem.total, "detalhe": rolagem.detalhe()}

    async def criar_criaturas(self, e: CriarCriaturas) -> dict:
        criadas = []
        for nova in e.criaturas:
            for n in range(nova.quantidade):
                nome = nova.nome if nova.quantidade == 1 else f"{nova.nome} {n + 1}"
                criatura = Criatura(
                    id=self.sala.novo_id_criatura(nova.nome),
                    nome=nome,
                    ca=nova.ca,
                    pv_max=nova.pv,
                    pv_atual=nova.pv,
                    modificadores=nova.modificadores,
                    salvaguardas=nova.salvaguardas,
                    bonus_iniciativa=nova.bonus_iniciativa,
                    ataques=nova.ataques,
                    notas=nova.notas,
                    aliado=nova.aliado,
                )
                self.sala.criaturas[criatura.id] = criatura
                criadas.append({"id": criatura.id, "nome": criatura.nome})
        await self._publicar("criaturas", nomes=[c["nome"] for c in criadas])
        return {"criadas": criadas}

    async def iniciar_combate(self, e: IniciarCombate) -> dict:
        ids = e.participantes or [
            *self.sala.fichas,
            *(c.id for c in self.sala.criaturas.values() if c.pv_atual > 0),
        ]
        ordem = []
        for entidade_id in dict.fromkeys(ids):
            entidade = self.sala.entidade(entidade_id)
            bonus = (
                entidade.iniciativa if isinstance(entidade, Ficha) else entidade.bonus_iniciativa
            )
            ordem.append(Participante(id=entidade_id, iniciativa=dados.d(20) + bonus))
        # Empates: maior bônus de Destreza primeiro; depois, sorte.
        ordem.sort(
            key=lambda p: (
                p.iniciativa,
                self.sala.entidade(p.id).bonus_atributo("des"),
                dados.d(100),
            ),
            reverse=True,
        )
        self.sala.combate = Combate(ordem=ordem)
        lista = [
            {"id": p.id, "nome": self.sala.nome_de(p.id), "iniciativa": p.iniciativa} for p in ordem
        ]
        await self._publicar("combate", ordem=lista)
        return {"ordem": lista}

    async def encerrar_combate(self, e: EncerrarCombate) -> dict:
        removidas = [c.nome for c in self.sala.criaturas.values() if c.pv_atual <= 0]
        self.sala.criaturas = {k: c for k, c in self.sala.criaturas.items() if c.pv_atual > 0}
        self.sala.combate = None
        await self._publicar("fim_combate")
        return {"removidas": removidas}

    async def alterar_condicao(self, e: AlterarCondicao) -> dict:
        alvo = self.sala.entidade(e.alvo)
        condicao = e.condicao.strip().lower()
        if normalizar(condicao).startswith("exaust"):
            if not isinstance(alvo, Ficha):
                raise regras.ErroRegra("exaustão só em personagens")
            alvo.exaustao = max(0, min(6, alvo.exaustao + (1 if e.ativa else -1)))
            texto = f"exaustão nível {alvo.exaustao}" + (" (morte)" if alvo.exaustao == 6 else "")
        else:
            conhecidas = {normalizar(c): c for c in CONDICOES}
            condicao = conhecidas.get(normalizar(condicao), condicao)
            if e.ativa and condicao not in alvo.condicoes:
                alvo.condicoes.append(condicao)
            if not e.ativa:
                alvo.condicoes = [c for c in alvo.condicoes if c != condicao]
            texto = f"{'ficou' if e.ativa else 'deixou de estar'} {condicao}"
        await self._publicar("condicao", quem=alvo.nome, texto=texto)
        return {"alvo": e.alvo, "condicoes": alvo.condicoes, "efeito": texto}

    async def usar_recurso(self, e: UsarRecurso) -> dict:
        ficha = self._ficha(e.personagem)
        efeito = regras.usar_recurso(ficha, e.recurso, e.quantidade)
        await self._publicar("recurso", quem=ficha.nome, texto=efeito)
        return {"efeito": efeito}

    async def descanso(self, e: Descanso) -> dict:
        ids = e.personagens or list(self.sala.fichas)
        efeitos = {}
        for personagem_id in ids:
            ficha = self._ficha(personagem_id)
            efeitos[personagem_id] = regras.descansar(ficha, e.tipo, e.dados_de_vida).efeitos
        await self._publicar("descanso", tipo=e.tipo, quem=[self.sala.nome_de(i) for i in ids])
        return {"efeitos": efeitos}

    async def salvaguarda_morte(self, e: SalvaguardaMorte) -> dict:
        ficha = self._ficha(e.personagem)
        await self._jogador_rola(e.personagem, "Salvaguarda contra a morte")
        resultado = regras.salvaguarda_contra_morte(ficha)
        await self._publicar(
            "morte",
            quem=ficha.nome,
            natural=resultado.natural,
            efeito=resultado.efeito,
            sucessos=resultado.sucessos,
            falhas=resultado.falhas,
        )
        return resultado.__dict__

    async def inventario(self, e: Inventario) -> dict:
        ficha = self._ficha(e.personagem)
        linhas = [linha for linha in ficha.inventario.split("\n") if linha.strip()]
        for item in e.remover:
            chave = normalizar(item)
            for i, linha in enumerate(linhas):
                if chave and chave in normalizar(linha):
                    linhas.pop(i)
                    break
            else:
                raise regras.ErroRegra(f"'{item}' não está no inventário de {ficha.nome}")
        linhas.extend(e.adicionar)
        texto = "\n".join(linhas)
        if len(texto) > 3000:
            raise regras.ErroRegra("inventário cheio demais (limite de 3000 caracteres)")
        for moeda, delta in e.moedas.items():
            if ficha.moedas.get(moeda, 0) + delta < 0:
                raise regras.ErroRegra(f"{ficha.nome} não tem {-delta} {moeda}")
        ficha.inventario = texto
        for moeda, delta in e.moedas.items():
            ficha.moedas[moeda] = ficha.moedas.get(moeda, 0) + delta
        await self._publicar(
            "inventario",
            quem=ficha.nome,
            adicionou=e.adicionar,
            removeu=e.remover,
            moedas=e.moedas,
        )
        return {"inventario": texto, "moedas": ficha.moedas}

    async def anotar(self, e: Anotar) -> dict:
        self.sala.diario.append(Nota(texto=e.texto, secreta=e.secreta, rodada=self.sala.rodada))
        if not e.secreta:
            await self._publicar("diario", texto=e.texto)
        return {"ok": True}

    async def consultar_ficha(self, e: ConsultarFicha) -> dict:
        entidade = self.sala.entidade(e.id)
        if isinstance(entidade, Ficha):
            return {"ficha": entidade.descricao_completa()}
        return {"criatura": entidade.model_dump()}

    async def consultar_livro(self, e: ConsultarLivro) -> dict:
        assert self.livro is not None
        return {"trechos": self.livro.buscar(e.consulta)}
