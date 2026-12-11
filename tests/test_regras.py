"""Dados, ficha e regras de 5.5, sem rede."""

import pytest

from mesa import dados, regras
from mesa.ficha import Ataque, Criatura, AtaqueCriatura, Ficha, Recurso


def guerreira(**extra) -> Ficha:
    base = dict(
        nome="Kitiara",
        classe="Guerreiro",
        nivel=5,
        atributos={"for": 16, "des": 14, "con": 14, "int": 10, "sab": 12, "car": 8},
        pericias_proficientes=["Atletismo", "percepcao"],
        pericias_especialista=[],
        salvaguardas_proficientes=["for", "con"],
        ca=18,
        pv_max=44,
        pv_atual=44,
        dado_de_vida="d10",
        dados_de_vida_restantes=5,
        ataques=[Ataque(nome="Espada Longa", atributo="for", dano="1d8", tipo_dano="cortante")],
        recursos=[Recurso(nome="Retomar o Fôlego", atual=1, maximo=1, recupera="curto")],
    )
    base.update(extra)
    return Ficha(**base)


def test_expressoes_de_dados():
    r = dados.rolar("2d6+3")
    assert 5 <= r.total <= 15 and r.modificador == 3
    assert len(dados.rolar("1d8", critico=True).dados[0][1]) == 2
    assert dados.rolar("7").total == 7
    assert -4 <= dados.rolar("1d4-5").total <= -1
    for ruim in ("", "d", "2d", "1d6+", "3x4", "1d6 1d4", "500d6", "1d1"):
        with pytest.raises(dados.ExpressaoInvalida):
            dados.rolar(ruim)


def test_vantagem_usa_o_maior():
    for _ in range(50):
        valor, rolados = dados.d20("vantagem")
        assert valor == max(rolados) and len(rolados) == 2
        valor, rolados = dados.d20("desvantagem")
        assert valor == min(rolados)


def test_valores_derivados_da_ficha():
    f = guerreira()
    assert f.proficiencia == 3
    assert f.bonus_pericia("Atletismo") == 6
    assert f.bonus_pericia("Furtividade") == 2
    assert f.bonus_salvaguarda("con") == 5 and f.bonus_salvaguarda("des") == 2
    assert f.bonus_ataque(f.ataques[0]) == 6
    assert f.dano_ataque(f.ataques[0]) == "1d8+3"
    assert f.percepcao_passiva == 14
    assert f.cd_magia is None
    especialista = guerreira(pericias_especialista=["atletismo"])
    assert especialista.bonus_pericia("atletismo") == 9


def test_pericia_desconhecida_e_rejeitada():
    with pytest.raises(ValueError):
        guerreira(pericias_proficientes=["Voar"])


def test_exaustao_reduz_testes():
    f = guerreira(exaustao=2)
    resultado = regras.teste(f, "kit", "pericia", "Atletismo", 10)
    assert resultado.bonus == 6 - 4


def test_dano_pv_temporarios_inconsciencia_e_morte():
    f = guerreira(pv_temp=5)
    assert regras.aplicar_dano(f, 3) == "absorvido pelos PV temporários"
    assert f.pv_temp == 2 and f.pv_atual == 44
    regras.aplicar_dano(f, 50)
    assert f.pv_atual == 0 and "inconsciente" in f.condicoes
    assert regras.aplicar_dano(f, 1, critico=True) == "falha contra a morte (2/3)"
    assert regras.curar(f, 5) == "recobrou a consciência"
    assert f.pv_atual == 5 and "inconsciente" not in f.condicoes
    assert regras.aplicar_dano(f, 5 + 44) == "morto (dano massivo)"


def test_criatura_derrotada_e_estado_visivel():
    c = Criatura(
        id="draconiano-1",
        nome="Draconiano Baaz",
        ca=15,
        pv_max=20,
        pv_atual=20,
        ataques=[AtaqueCriatura(nome="Espada", bonus=4, dano="1d6+2")],
    )
    assert c.estado_visivel == "ileso"
    regras.aplicar_dano(c, 15)
    assert c.estado_visivel == "gravemente ferido"
    assert regras.aplicar_dano(c, 10) == "derrotado" and c.pv_atual == 0


def test_ataque_acerta_ou_erra_contra_a_ca():
    f = guerreira()
    alvo = Criatura(id="a", nome="Alvo", ca=10, pv_max=500, pv_atual=500)
    for _ in range(30):
        r = regras.atacar(f, "kit", alvo, "a", "espada longa")
        assert r.total == r.natural + 6
        if r.natural == 1:
            assert not r.acertou
        elif r.critico or r.total >= 10:
            assert r.acertou and r.dano is not None
    with pytest.raises(regras.ErroRegra):
        regras.atacar(f, "kit", alvo, "a", "arco")


def test_recursos_e_espacos_de_magia():
    f = guerreira()
    f.conjuracao.espacos_max[0] = 2
    regras.usar_recurso(f, "espaco_1")
    regras.usar_recurso(f, "espaço 1")
    with pytest.raises(regras.ErroRegra):
        regras.usar_recurso(f, "espaco_1")
    regras.usar_recurso(f, "Retomar o Fôlego")
    with pytest.raises(regras.ErroRegra):
        regras.usar_recurso(f, "retomar o folego")
    regras.descansar(f, "curto")
    assert f.recursos[0].atual == 1 and f.conjuracao.espacos_usados[0] == 2
    f.pv_atual, f.exaustao, f.dados_de_vida_restantes = 10, 2, 0
    regras.descansar(f, "longo")
    assert f.pv_atual == 44 and f.exaustao == 1 and f.dados_de_vida_restantes == 5
    assert f.conjuracao.espacos_usados == [0] * 9


def test_salvaguarda_contra_morte_so_com_zero_pv():
    f = guerreira()
    with pytest.raises(regras.ErroRegra):
        regras.salvaguarda_contra_morte(f)
    f.pv_atual = 0
    resultado = regras.salvaguarda_contra_morte(f)
    assert resultado.sucessos + resultado.falhas >= 1 or f.pv_atual == 1
