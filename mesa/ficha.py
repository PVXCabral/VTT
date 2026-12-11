"""Fichas de personagem (D&D 5.5 / regras de 2024) e criaturas do mestre.

A ficha é editável pelo jogador: o sistema não monta classes nem magias, apenas
guarda os números e calcula o que deriva deles (modificadores, bônus de
proficiência, perícias, salvaguardas, ataques, CD de magia).
"""

from __future__ import annotations

import re
import unicodedata
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Atributo = Literal["for", "des", "con", "int", "sab", "car"]
ATRIBUTOS: dict[str, str] = {
    "for": "Força",
    "des": "Destreza",
    "con": "Constituição",
    "int": "Inteligência",
    "sab": "Sabedoria",
    "car": "Carisma",
}
PERICIAS: dict[str, tuple[str, str]] = {
    "acrobacia": ("des", "Acrobacia"),
    "adestrar_animais": ("sab", "Adestrar Animais"),
    "arcanismo": ("int", "Arcanismo"),
    "atletismo": ("for", "Atletismo"),
    "atuacao": ("car", "Atuação"),
    "enganacao": ("car", "Enganação"),
    "furtividade": ("des", "Furtividade"),
    "historia": ("int", "História"),
    "intimidacao": ("car", "Intimidação"),
    "intuicao": ("sab", "Intuição"),
    "investigacao": ("int", "Investigação"),
    "medicina": ("sab", "Medicina"),
    "natureza": ("int", "Natureza"),
    "percepcao": ("sab", "Percepção"),
    "persuasao": ("car", "Persuasão"),
    "prestidigitacao": ("des", "Prestidigitação"),
    "religiao": ("int", "Religião"),
    "sobrevivencia": ("sab", "Sobrevivência"),
}
CONDICOES = [
    "agarrado",
    "amedrontado",
    "atordoado",
    "caído",
    "cego",
    "contido",
    "enfeitiçado",
    "envenenado",
    "incapacitado",
    "inconsciente",
    "invisível",
    "paralisado",
    "petrificado",
    "surdo",
]

_Modelo = ConfigDict(extra="forbid", str_strip_whitespace=True)


def normalizar(texto: str) -> str:
    """Minúsculas, sem acentos, com _ no lugar de espaços: 'Adestrar Animais' -> 'adestrar_animais'."""
    sem_acento = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", sem_acento.lower()).strip("_")


def identificador(texto: str) -> str:
    return normalizar(texto).replace("_", "-")[:40] or "x"


def modificador(valor: int) -> int:
    return (valor - 10) // 2


class Ataque(BaseModel):
    model_config = _Modelo
    nome: str = Field(min_length=1, max_length=60)
    atributo: Atributo = "for"
    proficiente: bool = True
    bonus_extra: int = Field(default=0, ge=-10, le=20)
    dano: str = Field(default="1d6", max_length=40)
    soma_atributo_no_dano: bool = True
    tipo_dano: str = Field(default="", max_length=30)
    notas: str = Field(default="", max_length=200)


class Recurso(BaseModel):
    """Usos limitados: Retomar o Fôlego, Fúria, Canalizar Divindade etc."""

    model_config = _Modelo
    nome: str = Field(min_length=1, max_length=60)
    atual: int = Field(default=1, ge=0, le=99)
    maximo: int = Field(default=1, ge=0, le=99)
    recupera: Literal["curto", "longo", "nenhum"] = "longo"


class Conjuracao(BaseModel):
    model_config = _Modelo
    atributo: Atributo | None = None
    espacos_max: list[int] = Field(default_factory=lambda: [0] * 9)
    espacos_usados: list[int] = Field(default_factory=lambda: [0] * 9)
    magias: str = Field(default="", max_length=4000)

    @field_validator("espacos_max", "espacos_usados")
    @classmethod
    def nove_niveis(cls, valores: list[int]) -> list[int]:
        valores = (list(valores) + [0] * 9)[:9]
        if any(v < 0 or v > 9 for v in valores):
            raise ValueError("espaços de magia vão de 0 a 9 por nível")
        return valores


class SalvaguardasMorte(BaseModel):
    model_config = _Modelo
    sucessos: int = Field(default=0, ge=0, le=3)
    falhas: int = Field(default=0, ge=0, le=3)


class Ficha(BaseModel):
    model_config = _Modelo

    nome: str = Field(min_length=1, max_length=60)
    especie: str = Field(default="", max_length=60)
    classe: str = Field(
        default="", max_length=80, description="Ex.: Guerreiro 3 ou Mago 2 / Clérigo 1"
    )
    subclasse: str = Field(default="", max_length=60)
    nivel: int = Field(default=1, ge=1, le=20)
    antecedente: str = Field(default="", max_length=60)
    atributos: dict[Atributo, int] = Field(default_factory=lambda: {a: 10 for a in ATRIBUTOS})
    pericias_proficientes: list[str] = Field(default_factory=list)
    pericias_especialista: list[str] = Field(default_factory=list)
    salvaguardas_proficientes: list[Atributo] = Field(default_factory=list)
    ca: int = Field(default=10, ge=0, le=40)
    pv_max: int = Field(default=10, ge=1, le=999)
    pv_atual: int = Field(default=10, ge=0, le=999)
    pv_temp: int = Field(default=0, ge=0, le=999)
    dado_de_vida: str = Field(default="d8", max_length=10)
    dados_de_vida_restantes: int = Field(default=1, ge=0, le=20)
    deslocamento: str = Field(default="9 m", max_length=30)
    bonus_iniciativa_extra: int = Field(default=0, ge=-10, le=20)
    ataques: list[Ataque] = Field(default_factory=list, max_length=20)
    conjuracao: Conjuracao = Field(default_factory=Conjuracao)
    recursos: list[Recurso] = Field(default_factory=list, max_length=30)
    condicoes: list[str] = Field(default_factory=list)
    exaustao: int = Field(default=0, ge=0, le=6)
    inspiracao_heroica: bool = False
    salvaguardas_morte: SalvaguardasMorte = Field(default_factory=SalvaguardasMorte)
    caracteristicas: str = Field(default="", max_length=6000, description="Talentos e habilidades")
    proficiencias_e_idiomas: str = Field(default="", max_length=1000)
    inventario: str = Field(default="", max_length=3000)
    moedas: dict[Literal["pc", "pp", "pe", "po", "pl"], int] = Field(
        default_factory=lambda: {"pc": 0, "pp": 0, "pe": 0, "po": 0, "pl": 0}
    )
    aparencia_e_personalidade: str = Field(default="", max_length=2000)
    notas: str = Field(default="", max_length=2000)

    @field_validator("atributos")
    @classmethod
    def seis_atributos(cls, valores: dict[str, int]) -> dict[str, int]:
        completo = {a: int(valores.get(a, 10)) for a in ATRIBUTOS}
        if any(v < 1 or v > 30 for v in completo.values()):
            raise ValueError("atributos vão de 1 a 30")
        return completo

    @field_validator("pericias_proficientes", "pericias_especialista")
    @classmethod
    def pericias_conhecidas(cls, valores: list[str]) -> list[str]:
        chaves = []
        for valor in valores:
            chave = normalizar(valor)
            if chave not in PERICIAS:
                raise ValueError(f"perícia desconhecida: {valor}")
            if chave not in chaves:
                chaves.append(chave)
        return chaves

    @field_validator("condicoes")
    @classmethod
    def condicoes_limpas(cls, valores: list[str]) -> list[str]:
        return list(dict.fromkeys(v.strip().lower() for v in valores if v.strip()))[:20]

    # ---- valores derivados ----

    @property
    def proficiencia(self) -> int:
        return 2 + (self.nivel - 1) // 4

    def mod(self, atributo: str) -> int:
        return modificador(self.atributos[atributo])

    def bonus_pericia(self, pericia: str) -> int:
        chave = normalizar(pericia)
        atributo = PERICIAS[chave][0]
        bonus = self.mod(atributo)
        if chave in self.pericias_especialista:
            bonus += 2 * self.proficiencia
        elif chave in self.pericias_proficientes:
            bonus += self.proficiencia
        return bonus

    def bonus_atributo(self, atributo: str) -> int:
        return self.mod(atributo)

    def bonus_salvaguarda(self, atributo: str) -> int:
        bonus = self.mod(atributo)
        if atributo in self.salvaguardas_proficientes:
            bonus += self.proficiencia
        return bonus

    def bonus_ataque(self, ataque: Ataque) -> int:
        return (
            self.mod(ataque.atributo)
            + (self.proficiencia if ataque.proficiente else 0)
            + ataque.bonus_extra
        )

    def dano_ataque(self, ataque: Ataque) -> str:
        if not ataque.soma_atributo_no_dano or self.mod(ataque.atributo) == 0:
            return ataque.dano
        return f"{ataque.dano}{self.mod(ataque.atributo):+d}"

    @property
    def iniciativa(self) -> int:
        return self.mod("des") + self.bonus_iniciativa_extra

    @property
    def cd_magia(self) -> int | None:
        if not self.conjuracao.atributo:
            return None
        return 8 + self.proficiencia + self.mod(self.conjuracao.atributo)

    @property
    def ataque_magia(self) -> int | None:
        if not self.conjuracao.atributo:
            return None
        return self.proficiencia + self.mod(self.conjuracao.atributo)

    @property
    def percepcao_passiva(self) -> int:
        return 10 + self.bonus_pericia("percepcao")

    def resumo(self) -> str:
        """Uma linha de estado para o mestre IA."""
        partes = [
            f"PV {self.pv_atual}/{self.pv_max}"
            + (f" (+{self.pv_temp} temp)" if self.pv_temp else ""),
            f"CA {self.ca}",
        ]
        espacos = [
            f"{n + 1}º:{self.conjuracao.espacos_max[n] - self.conjuracao.espacos_usados[n]}"
            f"/{self.conjuracao.espacos_max[n]}"
            for n in range(9)
            if self.conjuracao.espacos_max[n]
        ]
        if espacos:
            partes.append("espaços " + " ".join(espacos))
        if self.recursos:
            partes.append(
                "recursos " + ", ".join(f"{r.nome} {r.atual}/{r.maximo}" for r in self.recursos)
            )
        if self.condicoes:
            partes.append("condições: " + ", ".join(self.condicoes))
        if self.exaustao:
            partes.append(f"exaustão {self.exaustao}")
        if self.pv_atual == 0:
            m = self.salvaguardas_morte
            partes.append(f"morrendo (sucessos {m.sucessos}, falhas {m.falhas})")
        return "; ".join(partes)

    def descricao_completa(self) -> str:
        """Ficha inteira em texto, para o mestre IA consultar."""
        atributos = ", ".join(
            f"{ATRIBUTOS[a]} {v} ({modificador(v):+d})" for a, v in self.atributos.items()
        )
        pericias = ", ".join(
            f"{PERICIAS[p][1]} {self.bonus_pericia(p):+d}"
            for p in PERICIAS
            if p in self.pericias_proficientes or p in self.pericias_especialista
        )
        salvas = ", ".join(f"{ATRIBUTOS[a]} {self.bonus_salvaguarda(a):+d}" for a in ATRIBUTOS)
        ataques = "; ".join(
            f"{a.nome} {self.bonus_ataque(a):+d}, {self.dano_ataque(a)} {a.tipo_dano}".strip()
            for a in self.ataques
        )
        linhas = [
            f"{self.nome} — {self.especie} {self.classe} {self.subclasse} (nível {self.nivel}), "
            f"antecedente {self.antecedente}".strip(),
            f"Atributos: {atributos}. Proficiência +{self.proficiencia}.",
            f"Estado: {self.resumo()}. Deslocamento {self.deslocamento}. "
            f"Iniciativa {self.iniciativa:+d}. Percepção passiva {self.percepcao_passiva}.",
            f"Salvaguardas: {salvas}.",
            f"Perícias treinadas: {pericias or 'nenhuma'}.",
            f"Ataques: {ataques or 'nenhum'}.",
        ]
        if self.cd_magia is not None:
            linhas.append(
                f"Conjuração ({ATRIBUTOS[self.conjuracao.atributo]}): CD {self.cd_magia}, "
                f"ataque {self.ataque_magia:+d}. Magias: {self.conjuracao.magias or '—'}"
            )
        for titulo, texto in (
            ("Características", self.caracteristicas),
            ("Proficiências e idiomas", self.proficiencias_e_idiomas),
            ("Inventário", self.inventario),
            ("Personalidade", self.aparencia_e_personalidade),
        ):
            if texto:
                linhas.append(f"{titulo}: {texto}")
        moedas = ", ".join(f"{v} {k}" for k, v in self.moedas.items() if v)
        if moedas:
            linhas.append(f"Moedas: {moedas}")
        return "\n".join(linhas)


class AtaqueCriatura(BaseModel):
    model_config = _Modelo
    nome: str = Field(min_length=1, max_length=60)
    bonus: int = Field(ge=-5, le=30, description="Bônus de ataque, ex.: 4 para +4")
    dano: str = Field(max_length=40, description="Ex.: 1d6+2")
    tipo_dano: str = Field(default="", max_length=30)


class Criatura(BaseModel):
    """Inimigos, aliados e NPCs que entram em testes ou combate."""

    model_config = _Modelo
    id: str
    nome: str = Field(min_length=1, max_length=60)
    ca: int = Field(ge=0, le=40)
    pv_max: int = Field(ge=1, le=9999)
    pv_atual: int = Field(ge=0, le=9999)
    modificadores: dict[Atributo, int] = Field(default_factory=dict)
    salvaguardas: dict[Atributo, int] = Field(default_factory=dict)
    bonus_iniciativa: int = 0
    ataques: list[AtaqueCriatura] = Field(default_factory=list)
    condicoes: list[str] = Field(default_factory=list)
    notas: str = Field(default="", max_length=1000)
    aliado: bool = False

    def bonus_atributo(self, atributo: str) -> int:
        return self.modificadores.get(atributo, 0)

    def bonus_salvaguarda(self, atributo: str) -> int:
        return self.salvaguardas.get(atributo, self.bonus_atributo(atributo))

    def bonus_pericia(self, pericia: str) -> int:
        return self.bonus_atributo(PERICIAS[normalizar(pericia)][0])

    @property
    def estado_visivel(self) -> str:
        """O que os jogadores veem, sem números de PV."""
        if self.pv_atual <= 0:
            return "derrotado"
        fracao = self.pv_atual / self.pv_max
        if fracao >= 1:
            return "ileso"
        if fracao > 0.5:
            return "ferido"
        return "gravemente ferido"

    def resumo(self) -> str:
        texto = f"{self.nome} [{self.id}] PV {self.pv_atual}/{self.pv_max}, CA {self.ca}"
        if self.condicoes:
            texto += ", " + ", ".join(self.condicoes)
        return texto
