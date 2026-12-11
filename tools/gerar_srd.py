"""Gera artefato/srd52.json a partir dos dados do 5etools, só com conteúdo do SRD 5.2.

O 5etools (https://github.com/5etools-mirror-3/5etools-src) reúne o texto de
vários livros da Wizards of the Coast. Este script copia apenas as entradas que o
próprio 5etools marca com ``srd52`` — o System Reference Document 5.2, liberado
sob CC-BY-4.0 —, porque a mesa e este repositório são públicos.

Uso:
    git clone --depth 1 --filter=blob:none --sparse \\
        https://github.com/5etools-mirror-3/5etools-src.git /tmp/5et
    (cd /tmp/5et && git sparse-checkout set --no-cone '/data/class/*' '/data/spells/*' \\
        /data/races.json /data/backgrounds.json /data/items-base.json /data/feats.json \\
        /data/generated/gendata-spell-source-lookup.json)
    python tools/gerar_srd.py /tmp/5et/data artefato/srd52.json
"""

from __future__ import annotations

import glob
import json
import re
import sys
from pathlib import Path

ATRIBUTOS = {"str": "for", "dex": "des", "con": "con", "int": "int", "wis": "sab", "cha": "car"}
PERICIAS = {
    "acrobatics": "acrobacia",
    "animal handling": "adestrar_animais",
    "arcana": "arcanismo",
    "athletics": "atletismo",
    "performance": "atuacao",
    "deception": "enganacao",
    "stealth": "furtividade",
    "history": "historia",
    "intimidation": "intimidacao",
    "insight": "intuicao",
    "investigation": "investigacao",
    "medicine": "medicina",
    "nature": "natureza",
    "perception": "percepcao",
    "persuasion": "persuasao",
    "sleight of hand": "prestidigitacao",
    "religion": "religiao",
    "survival": "sobrevivencia",
}
CLASSES_PT = {
    "Barbarian": "Bárbaro",
    "Bard": "Bardo",
    "Cleric": "Clérigo",
    "Druid": "Druida",
    "Fighter": "Guerreiro",
    "Monk": "Monge",
    "Paladin": "Paladino",
    "Ranger": "Patrulheiro",
    "Rogue": "Ladino",
    "Sorcerer": "Feiticeiro",
    "Warlock": "Bruxo",
    "Wizard": "Mago",
}
ESPECIES_PT = {
    "Dragonborn": "Draconato",
    "Dwarf": "Anão",
    "Elf": "Elfo",
    "Gnome": "Gnomo",
    "Goliath": "Golias",
    "Halfling": "Pequenino",
    "Human": "Humano",
    "Orc": "Orc",
    "Tiefling": "Tiferino",
}
ANTECEDENTES_PT = {
    "Acolyte": "Acólito",
    "Criminal": "Criminoso",
    "Sage": "Sábio",
    "Soldier": "Soldado",
}
DANO = {
    "A": "ácido",
    "B": "concussão",
    "C": "frio",
    "F": "fogo",
    "O": "energia",
    "L": "elétrico",
    "N": "necrótico",
    "P": "perfurante",
    "I": "veneno",
    "Y": "psíquico",
    "R": "radiante",
    "S": "cortante",
    "T": "trovejante",
}
ESCOLAS = {
    "A": "Abjuração",
    "C": "Conjuração",
    "D": "Adivinhação",
    "E": "Encantamento",
    "V": "Evocação",
    "I": "Ilusão",
    "N": "Necromancia",
    "T": "Transmutação",
}
# Colunas da tabela de classe que viram recursos com usos (e quando voltam).
RECURSOS = {
    "Rages": "longo",
    "Channel Divinity": "curto",
    "Wild Shape": "longo",
    "Second Wind": "curto",
    "Focus Points": "curto",
    "Sorcery Points": "longo",
}
_TAG = re.compile(r"\{@(\w+) ([^{}]*?)\}")


def texto(valor) -> str:
    """Tira as marcações do 5etools: {@spell Light|XPHB} -> Light, {@dc 15} -> DC 15."""

    def troca(m: re.Match) -> str:
        tag, partes = m.group(1), m.group(2).split("|")
        if tag == "dc":
            return f"DC {partes[0]}"
        if tag == "hit":
            return f"+{partes[0]}"
        if tag in ("scaledice", "scaledamage"):
            return partes[-1]
        if tag in (
            "classFeature",
            "subclassFeature",
            "filter",
            "book",
            "adventure",
            "quickref",
            "deity",
        ):
            return partes[0]
        if len(partes) >= 3 and partes[2]:
            return partes[2]
        return partes[0]

    anterior = None
    while anterior != valor:
        anterior, valor = valor, _TAG.sub(troca, valor)
    return valor


def entradas(lista, nivel: int = 0) -> str:
    """Achata as 'entries' do 5etools em texto simples."""
    partes = []
    for e in lista or []:
        if isinstance(e, str):
            partes.append(texto(e))
        elif isinstance(e, dict):
            nome = texto(e.get("name", ""))
            if e.get("type") in ("list",):
                for item in e.get("items", []):
                    if isinstance(item, dict):
                        cab = texto(item.get("name", ""))
                        corpo = entradas(item.get("entries") or [item.get("entry", "")], nivel + 1)
                        partes.append(f"- {cab} {corpo}".strip())
                    else:
                        partes.append(f"- {texto(item)}")
            elif e.get("type") == "table":
                if e.get("caption"):
                    partes.append(texto(e["caption"]))
                for linha in e.get("rows", []):
                    celulas = [
                        (
                            texto(c if isinstance(c, str) else json.dumps(c.get("roll", c)))
                            if not isinstance(c, (int, float))
                            else str(c)
                        )
                        for c in linha
                    ]
                    partes.append(" | ".join(celulas))
            else:
                corpo = entradas(e.get("entries") or e.get("items") or [], nivel + 1)
                partes.append(f"{nome}. {corpo}".strip(". ") if nome else corpo)
    return "\n".join(p for p in partes if p)


def srd(lista):
    return [x for x in lista if x.get("srd52")]


def classes(base: Path, magias_por_classe: dict) -> list[dict]:
    saida = []
    for arquivo in sorted(glob.glob(str(base / "class" / "class-*.json"))):
        dados = json.load(open(arquivo, encoding="utf-8"))
        for cl in srd(dados.get("class", [])):
            features = {}
            for f in dados.get("classFeature", []):
                if f.get("classSource") == cl["source"] and f.get("srd52"):
                    features[(f["name"], f["level"])] = entradas(f.get("entries"))
            lista = []
            for ref in cl.get("classFeatures", []):
                r = ref["classFeature"] if isinstance(ref, dict) else ref
                nome, _, _, lvl = (r.split("|") + ["", "", "", "1"])[:4]
                chave = (nome, int(lvl))
                if chave in features:
                    lista.append({"nivel": int(lvl), "nome": nome, "texto": features[chave]})
            subclasses = []
            for sc in dados.get("subclass", []):
                if not sc.get("srd52") or sc.get("classSource") != cl["source"]:
                    continue
                feats = [
                    {"nivel": f["level"], "nome": f["name"], "texto": entradas(f.get("entries"))}
                    for f in dados.get("subclassFeature", [])
                    if f.get("srd52")
                    and f.get("subclassShortName") == sc["shortName"]
                    and f.get("classSource") == cl["source"]
                ]
                subclasses.append(
                    {"nome": sc["name"], "caracteristicas": sorted(feats, key=lambda x: x["nivel"])}
                )
            espacos, colunas, pacto = None, {}, None
            for grupo in cl.get("classTableGroups", []):
                if "rowsSpellProgression" in grupo:
                    espacos = grupo["rowsSpellProgression"]
                for i, rotulo in enumerate(grupo.get("colLabels", [])):
                    nome = texto(rotulo)
                    if "rows" in grupo:
                        colunas[nome] = [linha[i] for linha in grupo["rows"]]
            if "Spell Slots" in colunas and "Slot Level" in colunas:
                pacto = {
                    "espacos": colunas["Spell Slots"],
                    "nivel": [int(re.sub(r"\D", "", str(v)) or 0) for v in colunas["Slot Level"]],
                }
            prof = cl.get("startingProficiencies", {})
            escolha = (prof.get("skills") or [{}])[0].get("choose", {})
            if "any" in (prof.get("skills") or [{}])[0]:
                escolha = {"from": list(PERICIAS), "count": prof["skills"][0]["any"]}
            saida.append(
                {
                    "nome": cl["name"],
                    "nome_pt": CLASSES_PT.get(cl["name"], cl["name"]),
                    "dado_de_vida": cl["hd"]["faces"],
                    "salvaguardas": [ATRIBUTOS[a] for a in cl.get("proficiency", [])],
                    "pericias_escolha": {
                        "de": [PERICIAS[s] for s in escolha.get("from", []) if s in PERICIAS],
                        "quantidade": escolha.get("count", 0),
                    },
                    "armaduras": [
                        texto(a if isinstance(a, str) else a.get("proficiency", ""))
                        for a in prof.get("armor", [])
                    ],
                    "armas": [
                        texto(a if isinstance(a, str) else a.get("proficiency", ""))
                        for a in prof.get("weapons", [])
                    ],
                    "ferramentas": [texto(t) for t in prof.get("tools", []) if isinstance(t, str)],
                    "conjuracao": ATRIBUTOS.get(cl.get("spellcastingAbility", ""), None),
                    "truques": cl.get("cantripProgression"),
                    "magias_preparadas": cl.get("preparedSpellsProgression"),
                    "espacos": espacos,
                    "pacto": pacto,
                    "colunas": {
                        k: v
                        for k, v in colunas.items()
                        if k in RECURSOS
                        or k
                        in (
                            "Rage Damage",
                            "Martial Arts",
                            "Sneak Attack",
                            "Bardic Die",
                            "Unarmored Movement",
                        )
                    },
                    "recuperacao": {k: v for k, v in RECURSOS.items() if k in colunas},
                    "titulo_subclasse": cl.get("subclassTitle", "Subclasse"),
                    "equipamento": entradas((cl.get("startingEquipment") or {}).get("entries")),
                    "caracteristicas": lista,
                    "subclasses": subclasses,
                    "lista_de_magias": sorted(magias_por_classe.get(cl["name"], [])),
                }
            )
    return saida


def especies(base: Path) -> list[dict]:
    dados = json.load(open(base / "races.json", encoding="utf-8"))
    saida = []
    for r in srd(dados["race"]):
        vel = r.get("speed", 30)
        vel = vel.get("walk", 30) if isinstance(vel, dict) else vel
        saida.append(
            {
                "nome": r["name"],
                "nome_pt": ESPECIES_PT.get(r["name"], r["name"]),
                "tamanho": "/".join(r.get("size", ["M"])),
                "deslocamento_pes": vel,
                "visao_no_escuro": r.get("darkvision", 0),
                "tracos": [
                    {"nome": texto(e.get("name", "")), "texto": entradas(e.get("entries"))}
                    for e in r.get("entries", [])
                    if isinstance(e, dict)
                ],
                "pv_extra_por_nivel": 1 if r["name"] == "Dwarf" else 0,
            }
        )
    return saida


def antecedentes(base: Path, talentos: dict) -> list[dict]:
    dados = json.load(open(base / "backgrounds.json", encoding="utf-8"))
    saida = []
    for b in srd(dados["background"]):
        atributos = []
        for a in b.get("ability", []):
            atributos = a.get("choose", {}).get("weighted", {}).get("from", atributos)
        talento = next(iter((b.get("feats") or [{}])[0]), "").split("|")[0]
        saida.append(
            {
                "nome": b["name"],
                "nome_pt": ANTECEDENTES_PT.get(b["name"], b["name"]),
                "atributos": [ATRIBUTOS[a] for a in atributos],
                "pericias": [
                    PERICIAS[k] for k in (b.get("skillProficiencies") or [{}])[0] if k in PERICIAS
                ],
                "ferramentas": [texto(k) for k in (b.get("toolProficiencies") or [{}])[0]],
                "talento": talento.title(),
                "talento_texto": talentos.get(talento.split(";")[0].strip().lower(), ""),
                "equipamento": entradas(
                    [
                        e
                        for e in b.get("entries", [])
                        if isinstance(e, dict) and e.get("type") == "list"
                    ]
                ),
            }
        )
    return saida


def magias(base: Path) -> tuple[list[dict], dict]:
    todas = []
    for arquivo in glob.glob(str(base / "spells" / "spells-*.json")):
        todas += json.load(open(arquivo, encoding="utf-8")).get("spell", [])
    busca = json.load(
        open(base / "generated" / "gendata-spell-source-lookup.json", encoding="utf-8")
    ).get("xphb", {})
    por_classe: dict[str, list[str]] = {}
    saida = []
    for s in srd(todas):
        classes_da_magia = sorted(
            (busca.get(s["name"].lower(), {}).get("class", {}).get("XPHB") or {}).keys()
        )
        for c in classes_da_magia:
            por_classe.setdefault(c, []).append(s["name"])
        tempo = s.get("time", [{}])[0]
        alcance = s.get("range", {})
        dist = alcance.get("distance", {})
        comp = s.get("components", {})
        dur = s.get("duration", [{}])[0]
        saida.append(
            {
                "nome": s["name"],
                "nivel": s["level"],
                "escola": ESCOLAS.get(s.get("school"), ""),
                "tempo": f"{tempo.get('number', 1)} {tempo.get('unit', '')}".strip(),
                "alcance": f"{dist.get('amount', '')} {dist.get('type', '')}".strip()
                or alcance.get("type", ""),
                "componentes": "".join(k.upper() for k in ("v", "s", "m") if comp.get(k)),
                "duracao": dur.get("type", "")
                + (
                    f" {dur['duration']['amount']} {dur['duration']['type']}"
                    if dur.get("duration")
                    else ""
                ),
                "concentracao": bool(dur.get("concentration")),
                "ritual": bool(s.get("meta", {}).get("ritual")),
                "classes": classes_da_magia,
                "texto": entradas(s.get("entries"))
                + (
                    "\n" + entradas(s.get("entriesHigherLevel"))
                    if s.get("entriesHigherLevel")
                    else ""
                ),
            }
        )
    return sorted(saida, key=lambda x: (x["nivel"], x["nome"])), por_classe


def itens(base: Path) -> tuple[list[dict], list[dict]]:
    dados = json.load(open(base / "items-base.json", encoding="utf-8"))
    propriedades = {
        "F": "acuidade",
        "L": "leve",
        "H": "pesada",
        "R": "alcance",
        "T": "arremesso",
        "2H": "duas mãos",
        "V": "versátil",
        "A": "munição",
        "LD": "recarga",
    }
    armas, armaduras = [], []
    for i in srd(dados["baseitem"]):
        if i.get("weapon") and i.get("dmg1"):
            props = []
            for p in i.get("property", []):
                codigo = (p.get("uid") or p.get("property", "")) if isinstance(p, dict) else p
                codigo = codigo.split("|")[0]
                props.append(propriedades.get(codigo, codigo))
            armas.append(
                {
                    "nome": i["name"],
                    "categoria": i.get("weaponCategory", ""),
                    "distancia": i.get("type", "").startswith("R"),
                    "dano": i["dmg1"],
                    "tipo_dano": DANO.get(i.get("dmgType", ""), ""),
                    "propriedades": props,
                    "maestria": [
                        (m if isinstance(m, str) else m.get("uid", "")).split("|")[0]
                        for m in i.get("mastery", [])
                    ],
                }
            )
        elif i.get("armor") or i.get("type", "").startswith("S|"):
            tipo = i.get("type", "").split("|")[0]
            armaduras.append(
                {
                    "nome": i["name"],
                    "ca": i.get("ac", 2),
                    "tipo": {"LA": "leve", "MA": "média", "HA": "pesada", "S": "escudo"}.get(
                        tipo, tipo
                    ),
                }
            )
    return armas, armaduras


def main(origem: str, destino: str) -> None:
    base = Path(origem)
    talentos_dados = json.load(open(base / "feats.json", encoding="utf-8"))
    talentos = {f["name"].lower(): entradas(f.get("entries")) for f in srd(talentos_dados["feat"])}
    lista_magias, por_classe = magias(base)
    armas, armaduras = itens(base)
    dados = {
        "licenca": (
            'This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the '
            "Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative "
            "Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode."
        ),
        "fonte": "Extraído dos dados do 5etools (5etools-mirror-3/5etools-src), só entradas marcadas srd52.",
        "classes": classes(base, por_classe),
        "especies": especies(base),
        "antecedentes": antecedentes(base, talentos),
        "talentos": [
            {
                "nome": f["name"],
                "categoria": f.get("category", ""),
                "texto": talentos[f["name"].lower()],
            }
            for f in srd(talentos_dados["feat"])
        ],
        "magias": lista_magias,
        "armas": armas,
        "armaduras": armaduras,
    }
    Path(destino).write_text(
        json.dumps(dados, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(
        f"{destino}: {len(dados['classes'])} classes, {len(dados['especies'])} espécies, "
        f"{len(dados['antecedentes'])} antecedentes, {len(dados['magias'])} magias, {len(armas)} armas, "
        f"{len(armaduras)} armaduras, {len(dados['talentos'])} talentos; {Path(destino).stat().st_size // 1024} KB"
    )


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
