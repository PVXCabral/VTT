"""Regras de D&D 5.5 aplicadas pelo servidor: testes, ataques, dano, cura e descansos."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from . import dados
from .ficha import ATRIBUTOS, PERICIAS, Criatura, Ficha, normalizar

Vantagem = Literal["normal", "vantagem", "desvantagem"]
TipoTeste = Literal["pericia", "atributo", "salvaguarda"]
Entidade = Ficha | Criatura


class ErroRegra(ValueError):
    """Ação impossível pelas regras ou pela ficha (ex.: sem espaços de magia)."""


def nome_do_teste(tipo: TipoTeste, nome: str) -> str:
    chave = normalizar(nome)
    if tipo == "pericia":
        if chave not in PERICIAS:
            raise ErroRegra(f"perícia desconhecida: {nome}")
        return PERICIAS[chave][1]
    atributo = _atributo(nome)
    rotulo = ATRIBUTOS[atributo]
    return f"salvaguarda de {rotulo}" if tipo == "salvaguarda" else f"teste de {rotulo}"


def _atributo(nome: str) -> str:
    chave = normalizar(nome)[:3]
    if chave not in ATRIBUTOS:
        raise ErroRegra(f"atributo desconhecido: {nome}")
    return chave


def bonus_do_teste(entidade: Entidade, tipo: TipoTeste, nome: str) -> int:
    if tipo == "pericia":
        if normalizar(nome) not in PERICIAS:
            raise ErroRegra(f"perícia desconhecida: {nome}")
        bonus = entidade.bonus_pericia(nome)
    elif tipo == "salvaguarda":
        bonus = entidade.bonus_salvaguarda(_atributo(nome))
    else:
        bonus = entidade.bonus_atributo(_atributo(nome))
    # Regras de 2024: cada nível de exaustão subtrai 2 de todo teste de d20.
    if isinstance(entidade, Ficha):
        bonus -= 2 * entidade.exaustao
    return bonus


@dataclass
class ResultadoTeste:
    alvo: str
    descricao: str
    dados: list[int]
    natural: int
    bonus: int
    total: int
    cd: int | None
    sucesso: bool | None
    vantagem: Vantagem = "normal"

    def para_ia(self) -> dict:
        return {
            "alvo": self.alvo,
            "teste": self.descricao,
            "d20": self.dados,
            "natural": self.natural,
            "bonus": self.bonus,
            "total": self.total,
            "cd": self.cd,
            "sucesso": self.sucesso,
        }


def teste(
    entidade: Entidade,
    alvo_id: str,
    tipo: TipoTeste,
    nome: str,
    cd: int | None,
    vantagem: Vantagem = "normal",
) -> ResultadoTeste:
    descricao = nome_do_teste(tipo, nome)
    bonus = bonus_do_teste(entidade, tipo, nome)
    natural, rolados = dados.d20(vantagem)
    total = natural + bonus
    return ResultadoTeste(
        alvo=alvo_id,
        descricao=descricao,
        dados=rolados,
        natural=natural,
        bonus=bonus,
        total=total,
        cd=cd,
        sucesso=None if cd is None else total >= cd,
        vantagem=vantagem,
    )


@dataclass
class ResultadoAtaque:
    atacante: str
    alvo: str
    ataque: str
    dados: list[int]
    natural: int
    bonus: int
    total: int
    ca_alvo: int
    acertou: bool
    critico: bool
    dano: dados.Rolagem | None = None
    efeito: str = ""

    def para_ia(self) -> dict:
        return {
            "atacante": self.atacante,
            "alvo": self.alvo,
            "ataque": self.ataque,
            "d20": self.dados,
            "total": self.total,
            "ca_alvo": self.ca_alvo,
            "acertou": self.acertou,
            "critico": self.critico,
            "dano": self.dano.total if self.dano else 0,
            "efeito": self.efeito,
        }


def encontrar_ataque(atacante: Entidade, nome: str):
    chave = normalizar(nome)
    for ataque in atacante.ataques:
        if normalizar(ataque.nome) == chave:
            return ataque
    for ataque in atacante.ataques:
        if chave in normalizar(ataque.nome):
            return ataque
    opcoes = ", ".join(a.nome for a in atacante.ataques) or "nenhum"
    raise ErroRegra(f"ataque '{nome}' não está na ficha. Opções: {opcoes}")


def atacar(
    atacante: Entidade,
    atacante_id: str,
    alvo: Entidade,
    alvo_id: str,
    nome_ataque: str,
    vantagem: Vantagem = "normal",
) -> ResultadoAtaque:
    ataque = encontrar_ataque(atacante, nome_ataque)
    if isinstance(atacante, Ficha):
        bonus = atacante.bonus_ataque(ataque) - 2 * atacante.exaustao
        expressao_dano = atacante.dano_ataque(ataque)
    else:
        bonus = ataque.bonus
        expressao_dano = ataque.dano
    natural, rolados = dados.d20(vantagem)
    total = natural + bonus
    critico = natural == 20
    acertou = critico or (natural != 1 and total >= alvo.ca)
    resultado = ResultadoAtaque(
        atacante=atacante_id,
        alvo=alvo_id,
        ataque=ataque.nome,
        dados=rolados,
        natural=natural,
        bonus=bonus,
        total=total,
        ca_alvo=alvo.ca,
        acertou=acertou,
        critico=critico,
    )
    if acertou:
        resultado.dano = dados.rolar(expressao_dano, critico=critico)
        resultado.efeito = aplicar_dano(alvo, max(0, resultado.dano.total), critico=critico)
    return resultado


def aplicar_dano(alvo: Entidade, valor: int, critico: bool = False) -> str:
    """Aplica dano e devolve o efeito em texto (ex.: 'caiu inconsciente')."""
    if valor <= 0:
        return "sem dano"
    if isinstance(alvo, Criatura):
        alvo.pv_atual = max(0, alvo.pv_atual - valor)
        return "derrotado" if alvo.pv_atual == 0 else ""
    restante = valor
    if alvo.pv_temp:
        absorvido = min(alvo.pv_temp, restante)
        alvo.pv_temp -= absorvido
        restante -= absorvido
    if restante == 0:
        return "absorvido pelos PV temporários"
    if alvo.pv_atual == 0:
        # Dano em quem já está com 0 PV: uma falha na salvaguarda contra morte (duas se crítico).
        if restante >= alvo.pv_max:
            alvo.salvaguardas_morte.falhas = 3
            return "morto"
        morte = alvo.salvaguardas_morte
        morte.falhas = min(3, morte.falhas + (2 if critico else 1))
        return "morto" if morte.falhas >= 3 else f"falha contra a morte ({morte.falhas}/3)"
    excedente = restante - alvo.pv_atual
    alvo.pv_atual = max(0, alvo.pv_atual - restante)
    if alvo.pv_atual > 0:
        return ""
    if excedente >= alvo.pv_max:
        alvo.salvaguardas_morte.falhas = 3
        return "morto (dano massivo)"
    if "inconsciente" not in alvo.condicoes:
        alvo.condicoes.append("inconsciente")
    alvo.salvaguardas_morte.sucessos = 0
    alvo.salvaguardas_morte.falhas = 0
    return "caiu inconsciente"


def curar(alvo: Entidade, valor: int) -> str:
    if valor <= 0:
        return ""
    estava_caido = alvo.pv_atual == 0
    alvo.pv_atual = min(alvo.pv_max, alvo.pv_atual + valor)
    if isinstance(alvo, Ficha) and estava_caido:
        alvo.salvaguardas_morte.sucessos = 0
        alvo.salvaguardas_morte.falhas = 0
        alvo.condicoes = [c for c in alvo.condicoes if c != "inconsciente"]
        return "recobrou a consciência"
    return ""


@dataclass
class ResultadoMorte:
    natural: int
    efeito: str
    sucessos: int
    falhas: int


def salvaguarda_contra_morte(ficha: Ficha) -> ResultadoMorte:
    if ficha.pv_atual > 0:
        raise ErroRegra(f"{ficha.nome} não está com 0 PV")
    natural = dados.d(20)
    morte = ficha.salvaguardas_morte
    if natural == 20:
        curar(ficha, 1)
        efeito = "20 natural: recupera 1 PV e acorda"
    elif natural == 1:
        morte.falhas = min(3, morte.falhas + 2)
        efeito = "1 natural: duas falhas"
    elif natural >= 10:
        morte.sucessos = min(3, morte.sucessos + 1)
        efeito = "sucesso"
    else:
        morte.falhas = min(3, morte.falhas + 1)
        efeito = "falha"
    if morte.falhas >= 3:
        efeito += "; morreu"
    elif morte.sucessos >= 3:
        efeito += "; estável"
    return ResultadoMorte(natural, efeito, morte.sucessos, morte.falhas)


def usar_recurso(ficha: Ficha, recurso: str, quantidade: int = 1) -> str:
    """Gasta um espaço de magia ('espaco_3' para 3º nível) ou um recurso da ficha."""
    if quantidade < 1:
        raise ErroRegra("quantidade deve ser pelo menos 1")
    chave = normalizar(recurso)
    if chave.startswith("espaco"):
        digitos = "".join(c for c in chave if c.isdigit())
        if not digitos or not 1 <= int(digitos) <= 9:
            raise ErroRegra("use espaco_1 a espaco_9")
        nivel = int(digitos) - 1
        conj = ficha.conjuracao
        livres = conj.espacos_max[nivel] - conj.espacos_usados[nivel]
        if livres < quantidade:
            raise ErroRegra(
                f"{ficha.nome} não tem espaço de {nivel + 1}º nível livre "
                f"({livres}/{conj.espacos_max[nivel]})"
            )
        conj.espacos_usados[nivel] += quantidade
        return f"espaço de {nivel + 1}º nível: restam {livres - quantidade}"
    for item in ficha.recursos:
        if normalizar(item.nome) == chave:
            if item.atual < quantidade:
                raise ErroRegra(f"{ficha.nome} não tem {item.nome} disponível ({item.atual})")
            item.atual -= quantidade
            return f"{item.nome}: restam {item.atual}/{item.maximo}"
    opcoes = ", ".join(r.nome for r in ficha.recursos) or "nenhum"
    raise ErroRegra(f"recurso '{recurso}' não está na ficha. Recursos: {opcoes}")


@dataclass
class ResultadoDescanso:
    tipo: str
    efeitos: list[str] = field(default_factory=list)


def descansar(ficha: Ficha, tipo: Literal["curto", "longo"], dados_de_vida: int = 0):
    resultado = ResultadoDescanso(tipo)
    if tipo == "curto":
        gastar = min(dados_de_vida, ficha.dados_de_vida_restantes)
        if gastar and ficha.pv_atual < ficha.pv_max:
            expressao = f"{gastar}{ficha.dado_de_vida}"
            if ficha.mod("con"):
                expressao += f"{ficha.mod('con') * gastar:+d}"
            rolagem = dados.rolar(expressao)
            ficha.dados_de_vida_restantes -= gastar
            curar(ficha, max(gastar, rolagem.total))
            resultado.efeitos.append(f"gastou {gastar} dado(s) de vida: +{rolagem.total} PV")
        for recurso in ficha.recursos:
            if recurso.recupera == "curto":
                recurso.atual = recurso.maximo
        resultado.efeitos.append("recursos de descanso curto recuperados")
        return resultado
    # Descanso longo (2024): todos os PV e dados de vida, espaços, recursos; -1 exaustão.
    ficha.pv_atual = ficha.pv_max
    ficha.pv_temp = 0
    ficha.dados_de_vida_restantes = ficha.nivel
    ficha.conjuracao.espacos_usados = [0] * 9
    for recurso in ficha.recursos:
        if recurso.recupera in ("curto", "longo"):
            recurso.atual = recurso.maximo
    ficha.salvaguardas_morte.sucessos = 0
    ficha.salvaguardas_morte.falhas = 0
    ficha.condicoes = [c for c in ficha.condicoes if c != "inconsciente"]
    if ficha.exaustao:
        ficha.exaustao -= 1
    resultado.efeitos.append("PV, dados de vida, espaços de magia e recursos recuperados")
    return resultado
