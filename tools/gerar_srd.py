"""Gera artefato/dnd2024.json com o sistema de D&D 2024 (5.5) a partir do 5etools.

O 5etools (https://github.com/5etools-mirror-3/5etools-src) reúne os livros da
Wizards of the Coast. A mesa e este repositório são públicos, então:

- entradas do SRD 5.2 (marcadas ``srd52`` pelo 5etools, licença CC-BY-4.0) vêm
  completas, com o texto das regras;
- o resto do Livro do Jogador 2024 (XPHB) e as opções de Dragonlance (DSotDQ)
  vêm só com dados mecânicos — nomes, níveis, proficiências, opções de
  atributo, círculo e escola de magias —, sem o texto descritivo do livro.

Uso:
    git clone --depth 1 --filter=blob:none --sparse \\
        https://github.com/5etools-mirror-3/5etools-src.git /tmp/5et
    (cd /tmp/5et && git sparse-checkout set --no-cone '/data/class/*' '/data/spells/*' \\
        /data/races.json /data/backgrounds.json /data/items-base.json /data/feats.json \\
        /data/optionalfeatures.json /data/generated/gendata-spell-source-lookup.json)
    python tools/gerar_srd.py /tmp/5et/data artefato/dnd2024.json
"""

from __future__ import annotations

import glob
import json
import re
import sys
from pathlib import Path

FONTES = ("XPHB", "DSotDQ")
ATRIBUTOS = {"str": "for", "dex": "des", "con": "con", "int": "int", "wis": "sab", "cha": "car"}
PERICIAS = {
    "acrobatics": "acrobacia", "animal handling": "adestrar_animais", "arcana": "arcanismo",
    "athletics": "atletismo", "performance": "atuacao", "deception": "enganacao",
    "stealth": "furtividade", "history": "historia", "intimidation": "intimidacao",
    "insight": "intuicao", "investigation": "investigacao", "medicine": "medicina",
    "nature": "natureza", "perception": "percepcao", "persuasion": "persuasao",
    "sleight of hand": "prestidigitacao", "religion": "religiao", "survival": "sobrevivencia",
}
CLASSES_PT = {
    "Barbarian": "Bárbaro", "Bard": "Bardo", "Cleric": "Clérigo", "Druid": "Druida",
    "Fighter": "Guerreiro", "Monk": "Monge", "Paladin": "Paladino", "Ranger": "Patrulheiro",
    "Rogue": "Ladino", "Sorcerer": "Feiticeiro", "Warlock": "Bruxo", "Wizard": "Mago",
}
ESPECIES_PT = {
    "Aasimar": "Aasimar", "Dragonborn": "Draconato", "Dwarf": "Anão", "Elf": "Elfo", "Gnome": "Gnomo",
    "Goliath": "Golias", "Halfling": "Pequenino", "Human": "Humano", "Orc": "Orc",
    "Tiefling": "Tiferino", "Kender": "Kender",
}
ANTECEDENTES_PT = {
    "Acolyte": "Acólito", "Artisan": "Artesão", "Charlatan": "Charlatão", "Criminal": "Criminoso",
    "Entertainer": "Artista", "Farmer": "Fazendeiro", "Guard": "Guarda", "Guide": "Guia",
    "Hermit": "Eremita", "Merchant": "Mercador", "Noble": "Nobre", "Sage": "Sábio",
    "Sailor": "Marinheiro", "Scribe": "Escriba", "Soldier": "Soldado", "Wayfarer": "Andarilho",
    "Knight of Solamnia": "Cavaleiro de Solâmnia", "Mage of High Sorcery": "Mago da Alta Feitiçaria",
}
DANO = {"A": "ácido", "B": "concussão", "C": "frio", "F": "fogo", "O": "energia", "L": "elétrico",
        "N": "necrótico", "P": "perfurante", "I": "veneno", "Y": "psíquico", "R": "radiante",
        "S": "cortante", "T": "trovejante"}
ESCOLAS = {"A": "Abjuração", "C": "Conjuração", "D": "Adivinhação", "E": "Encantamento",
           "V": "Evocação", "I": "Ilusão", "N": "Necromancia", "T": "Transmutação"}
# Colunas da tabela de classe que viram recursos com usos, e quando voltam.
RECURSOS = {
    "Rages": "longo", "Channel Divinity": "curto", "Wild Shape": "longo",
    "Second Wind": "curto", "Focus Points": "curto", "Sorcery Points": "longo",
}
# Colunas mostradas como valores da classe (dados de dano, contagens de escolhas).
VALORES = ("Rage Damage", "Martial Arts", "Sneak Attack", "Bardic Die", "Unarmored Movement",
           "Weapon Mastery", "Invocations", "Favored Enemy")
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
        if tag in ("classFeature", "subclassFeature", "filter", "book", "adventure", "quickref", "deity"):
            return partes[0]
        if len(partes) >= 3 and partes[2]:
            return partes[2]
        return partes[0]

    anterior = None
    while anterior != valor:
        anterior, valor = valor, _TAG.sub(troca, valor)
    return valor


def entradas(lista) -> str:
    """Achata as 'entries' do 5etools em texto simples."""
    partes = []
    for e in lista or []:
        if isinstance(e, str):
            partes.append(texto(e))
        elif isinstance(e, dict):
            nome = texto(e.get("name", ""))
            if e.get("type") == "list":
                for item in e.get("items", []):
                    if isinstance(item, dict):
                        corpo = entradas(item.get("entries") or [item.get("entry", "")])
                        partes.append(f"- {texto(item.get('name', ''))} {corpo}".strip())
                    else:
                        partes.append(f"- {texto(item)}")
            elif e.get("type") == "table":
                if e.get("caption"):
                    partes.append(texto(e["caption"]))
                for linha in e.get("rows", []):
                    partes.append(" | ".join(
                        str(c) if isinstance(c, (int, float)) else texto(c if isinstance(c, str) else json.dumps(c.get("roll", c)))
                        for c in linha))
            else:
                corpo = entradas(e.get("entries") or e.get("items") or [])
                partes.append(f"{nome}. {corpo}".strip(". ") if nome else corpo)
    return "\n".join(p for p in partes if p)


def texto_se_srd(obj, campo="entries") -> str:
    return entradas(obj.get(campo)) if obj.get("srd52") else ""


def unir_repetidas(lista: list[dict]) -> list[dict]:
    """Uma característica que volta em níveis maiores (Metamagic 2/10/17) vira uma só."""
    saida, por_nome = [], {}
    for f in sorted(lista, key=lambda x: x["nivel"]):
        if f["nome"] in por_nome:
            por_nome[f["nome"]]["niveis"].append(f["nivel"])
            continue
        item = {**f, "niveis": [f["nivel"]]}
        por_nome[f["nome"]] = item
        saida.append(item)
    return saida


_NOMES_MAGIAS: dict[str, str] = {}


def nome_magia(ref: str) -> str:
    """'cure wounds|xphb' ou 'sacred flame#c' -> nome como no conjunto de magias."""
    bruto = ref.split("|")[0].split("#")[0].strip()
    return _NOMES_MAGIAS.get(bruto.lower(), bruto.title())


def _por_nivel(mapa: dict) -> list[dict]:
    """{'3': ['aid|xphb', ...], ...} -> [{'nivel': 3, 'magias': ['Aid', ...]}] (só magias fixas)."""
    saida = []
    for nivel, lista in (mapa or {}).items():
        if isinstance(lista, dict):  # {'ritual': [...]} ou {'daily': {...}}
            itens = []
            for v in lista.values():
                itens += v if isinstance(v, list) else [x for vv in v.values() for x in vv]
            lista = itens
        nomes = [nome_magia(x) for x in lista if isinstance(x, str)]
        if nomes:
            saida.append({"nivel": int(re.sub(r"\D", "", str(nivel)) or 1), "magias": nomes})
    return sorted(saida, key=lambda x: x["nivel"])


def magias_da_subclasse(sc: dict) -> dict:
    """Magias sempre preparadas, grupos (tipo de terra, fases da lua) e escolhas extras."""
    adicionais = sc.get("additionalSpells") or []
    grupos, escolhas = [], []
    for grupo in adicionais:
        fixas = []
        for chave in ("prepared", "known", "innate"):
            fixas += _por_nivel(grupo.get(chave))
            for nivel, lista in (grupo.get(chave) or {}).items():
                if isinstance(lista, list):
                    for x in lista:
                        if isinstance(x, dict) and "choose" in x:
                            filtro = dict(p.split("=") for p in x["choose"].split("|") if "=" in p)
                            escolhas.append({
                                "nivel": int(nivel),
                                "niveis": [int(v) for v in filtro.get("level", "0").split(";")],
                                "classes": filtro.get("class", "").split(";"),
                                "escola": ESCOLAS.get(filtro.get("school", ""), ""),
                                # "prepared": sempre preparada (Lore); "known" do Mago: vai para o grimório.
                                "preparada": chave == "prepared",
                            })
        if fixas:
            grupos.append({"nome": grupo.get("name", ""), "por_nivel": fixas})
    saida = {}
    if len(grupos) > 1:
        # Círculo da Terra: escolhe um tipo de terra. Feitiçaria Lunar: ganha as três fases.
        saida["magias_grupos"] = grupos
        saida["magias_grupos_modo"] = "escolha" if all(g["nome"].endswith("Land") for g in grupos) else "todas"
    elif grupos:
        saida["magias_sempre"] = grupos[0]["por_nivel"]
    if escolhas:
        juntas = {}
        for e in escolhas:
            chave = (e["nivel"], tuple(e["niveis"]), tuple(e["classes"]), e["escola"], e["preparada"])
            juntas[chave] = juntas.get(chave, 0) + 1
        saida["magias_escolha"] = [{"nivel": k[0], "niveis": list(k[1]), "classes": list(k[2]), "escola": k[3],
                                    "preparada": k[4], "quantidade": q} for k, q in sorted(juntas.items())]
    return saida


def conjuracao_da_subclasse(sc: dict) -> dict | None:
    if not sc.get("casterProgression"):
        return None
    espacos = None
    for grupo in sc.get("subclassTableGroups", []):
        if "rowsSpellProgression" in grupo:
            espacos = [(linha + [0] * 9)[:9] for linha in grupo["rowsSpellProgression"]]
    lista = "Wizard"
    for grupo in sc.get("additionalSpells") or []:
        for itens in (grupo.get("expanded") or {}).values():
            for x in itens:
                m = re.search(r"class=(\w+)", x.get("all", "") if isinstance(x, dict) else "")
                if m:
                    lista = m.group(1)
    return {"atributo": ATRIBUTOS[sc["spellcastingAbility"]], "truques": sc.get("cantripProgression"),
            "preparadas": sc.get("preparedSpellsProgression"), "espacos": espacos, "lista": lista}


def tabela_da_subclasse(sc: dict) -> list[dict]:
    """Colunas extras (dados de energia psiônica etc.), menos as de magia."""
    saida = []
    for grupo in sc.get("subclassTableGroups", []):
        if "rows" not in grupo or "rowsSpellProgression" in grupo:
            continue
        for i, rotulo in enumerate(grupo.get("colLabels", [])):
            nome = texto(rotulo)
            if "Prepared" in nome or "Cantrips" in nome:
                continue
            valores = [texto(l[i]).lower() if isinstance(l[i], str) else l[i] for l in grupo["rows"]]
            saida.append({"rotulo": nome, "valores": valores})
    return saida


def classes(base: Path, magias_por_classe: dict) -> list[dict]:
    saida = []
    for arquivo in sorted(glob.glob(str(base / "class" / "class-*.json"))):
        dados = json.load(open(arquivo, encoding="utf-8"))
        for cl in dados.get("class", []):
            if cl.get("source") != "XPHB":
                continue
            textos = {(f["name"], f["level"]): texto_se_srd(f) for f in dados.get("classFeature", [])
                      if f.get("classSource") == "XPHB"}
            feats = []
            for ref in cl.get("classFeatures", []):
                r = ref["classFeature"] if isinstance(ref, dict) else ref
                nome, _, _, lvl = (r.split("|") + ["", "", "", "1"])[:4]
                if nome in ("Subclass Feature",):
                    continue
                feats.append({"nivel": int(lvl), "nome": nome, "texto": textos.get((nome, int(lvl)), "")})
            subclasses = []
            for sc in dados.get("subclass", []):
                if sc.get("classSource") != "XPHB" or sc.get("source") not in FONTES:
                    continue
                sfeats = [
                    {"nivel": f["level"], "nome": f["name"], "texto": texto_se_srd(f)}
                    for f in dados.get("subclassFeature", [])
                    if f.get("subclassShortName") == sc["shortName"] and f.get("classSource") == "XPHB"
                    and f.get("subclassSource") == sc["source"]
                ]
                fonte_magias = sc
                if "_copy" in sc:  # Feitiçaria Lunar (2024) copia a versão do DSotDQ
                    original = next((x for x in dados.get("subclass", []) if x["name"] == sc["_copy"]["name"]
                                     and x["source"] == sc["_copy"]["source"] and x is not sc and "_copy" not in x), {})
                    fonte_magias = {**original, **{k: v for k, v in sc.items() if k != "_copy"}}
                    if not sfeats:
                        sfeats = [{"nivel": f["level"], "nome": f["name"], "texto": ""} for f in dados.get("subclassFeature", [])
                                  if f.get("subclassShortName") == sc["shortName"] and f.get("subclassSource") == sc["source"]]
                item = {"nome": sc["name"], "fonte": sc["source"], "srd": bool(sc.get("srd52")),
                        "caracteristicas": unir_repetidas(sfeats), **magias_da_subclasse(fonte_magias)}
                conj = conjuracao_da_subclasse(sc)
                if conj:
                    item["conjuracao"] = conj
                tabela = tabela_da_subclasse(sc)
                if tabela:
                    item["tabela"] = tabela
                for op in sc.get("optionalfeatureProgression", []):
                    item.setdefault("opcoes", []).append({"nome": op["name"], "tipo": op["featureType"][0],
                                                          "progressao": {int(k): v for k, v in op["progression"].items()}})
                for fp in sc.get("featProgression", []):
                    item.setdefault("talentos", []).append({"categoria": "Estilo de Luta" if "FS" in fp.get("category", []) else "Geral",
                                                            "progressao": {int(k): v for k, v in fp["progression"].items()}})
                subclasses.append(item)
            espacos, colunas, pacto = None, {}, None
            for grupo in cl.get("classTableGroups", []):
                if "rowsSpellProgression" in grupo:
                    espacos = grupo["rowsSpellProgression"]
                for i, rotulo in enumerate(grupo.get("colLabels", [])):
                    if "rows" in grupo:
                        colunas[texto(rotulo)] = [linha[i] for linha in grupo["rows"]]
            if "Spell Slots" in colunas and "Slot Level" in colunas:
                pacto = {"espacos": colunas["Spell Slots"],
                         "nivel": [int(re.sub(r"\D", "", str(v)) or 0) for v in colunas["Slot Level"]]}
            prof = cl.get("startingProficiencies", {})
            pericias = (prof.get("skills") or [{}])[0]
            escolha = pericias.get("choose", {})
            if "any" in pericias:
                escolha = {"from": list(PERICIAS), "count": pericias["any"]}
            valores = {}
            for k, v in colunas.items():
                if k in RECURSOS or k in VALORES:
                    valores[k] = [(int(x) if x.strip().isdigit() else texto(x)) if isinstance(x, str) else (x.get("toRoll") and "".join(
                        f"{d['number']}d{d['faces']}" for d in x["toRoll"]) or x.get("value", x)) if isinstance(x, dict) else x
                        for x in v]
            saida.append({
                "nome": cl["name"],
                "nome_pt": CLASSES_PT.get(cl["name"], cl["name"]),
                "srd": bool(cl.get("srd52")),
                "dado_de_vida": cl["hd"]["faces"],
                "atributo_principal": [ATRIBUTOS[a] for p in cl.get("primaryAbility", []) for a in p if a in ATRIBUTOS],
                "salvaguardas": [ATRIBUTOS[a] for a in cl.get("proficiency", [])],
                "pericias_escolha": {"de": [PERICIAS[s] for s in escolha.get("from", []) if s in PERICIAS],
                                     "quantidade": escolha.get("count", 0)},
                "armaduras": [texto(a if isinstance(a, str) else a.get("proficiency", "")) for a in prof.get("armor", [])],
                "armas": [texto(a if isinstance(a, str) else a.get("proficiency", "")) for a in prof.get("weapons", [])],
                "ferramentas": [texto(t) for t in prof.get("tools", []) if isinstance(t, str)],
                "conjuracao": ATRIBUTOS.get(cl.get("spellcastingAbility", ""), None),
                "truques": cl.get("cantripProgression"),
                "magias_preparadas": cl.get("preparedSpellsProgression"),
                "espacos": espacos,
                "pacto": pacto,
                "colunas": valores,
                "recuperacao": {k: v for k, v in RECURSOS.items() if k in colunas},
                "titulo_subclasse": texto(cl.get("subclassTitle", "Subclasse")),
                "equipamento": entradas((cl.get("startingEquipment") or {}).get("entries")),
                "caracteristicas": unir_repetidas(feats),
                "subclasses": sorted(subclasses, key=lambda s: (not s["srd"], s["nome"])),
                "lista_de_magias": sorted(set(magias_por_classe.get(cl["name"], []))),
            })
    return saida


def especies(base: Path) -> list[dict]:
    dados = json.load(open(base / "races.json", encoding="utf-8"))
    saida = []
    for r in dados["race"]:
        if r.get("source") not in FONTES:
            continue
        vel = r.get("speed", 30)
        vel = vel.get("walk", 30) if isinstance(vel, dict) else vel
        pericias = (r.get("skillProficiencies") or [{}])[0]
        escolha = {"de": [PERICIAS[s] for s in pericias.get("choose", {}).get("from", []) if s in PERICIAS],
                   "quantidade": pericias.get("choose", {}).get("count", 1) if pericias.get("choose") else 0}
        if "any" in pericias:
            escolha = {"de": list(PERICIAS.values()), "quantidade": pericias["any"]}
        saida.append({
            "nome": r["name"], "nome_pt": ESPECIES_PT.get(r["name"], r["name"]), "fonte": r["source"],
            "srd": bool(r.get("srd52")),
            "tamanho": "/".join(r.get("size", ["M"])),
            "deslocamento_pes": vel,
            "visao_no_escuro": r.get("darkvision", 0) or 0,
            "pericias_escolha": escolha,
            "tracos": [{"nome": texto(e.get("name", "")), "texto": entradas(e.get("entries")) if r.get("srd52") else ""}
                       for e in r.get("entries", []) if isinstance(e, dict) and e.get("name")],
        })
    return sorted(saida, key=lambda e: e["nome_pt"])


def antecedentes(base: Path, talentos: dict) -> list[dict]:
    dados = json.load(open(base / "backgrounds.json", encoding="utf-8"))
    saida = []
    for b in dados["background"]:
        if b.get("source") not in FONTES:
            continue
        atributos = list(ATRIBUTOS)
        for a in b.get("ability") or []:
            atributos = a.get("choose", {}).get("weighted", {}).get("from", atributos)
        talento = next(iter((b.get("feats") or [{}])[0]), "").split("|")[0]
        nome_talento, _, variante = (p.strip() for p in talento.partition(";"))
        nome_talento = nome_talento.lower()
        idiomas = (b.get("languageProficiencies") or [{}])[0]
        saida.append({
            "nome": b["name"], "nome_pt": ANTECEDENTES_PT.get(b["name"], b["name"]), "fonte": b["source"],
            "srd": bool(b.get("srd52")),
            "atributos": [ATRIBUTOS[a] for a in atributos],
            "pericias": [PERICIAS[k] for k in (b.get("skillProficiencies") or [{}])[0] if k in PERICIAS],
            "ferramentas": [texto(k) for k in (b.get("toolProficiencies") or [{}])[0] if k not in ("choose", "any")],
            "idiomas_extras": idiomas.get("anyStandard", 0),
            "talento": talentos.get(nome_talento, {}).get("nome", nome_talento.title()) + (f" ({variante.title()})" if variante else ""),
            "talento_texto": talentos.get(nome_talento, {}).get("texto", ""),
            "equipamento": entradas([e for e in b.get("entries", []) if isinstance(e, dict) and e.get("type") == "list"]) if b.get("srd52") else "",
        })
    return sorted(saida, key=lambda e: e["nome_pt"])


def magias(base: Path) -> tuple[list[dict], dict]:
    todas = []
    for arquivo in glob.glob(str(base / "spells" / "spells-*.json")):
        todas += json.load(open(arquivo, encoding="utf-8")).get("spell", [])
    busca = json.load(open(base / "generated" / "gendata-spell-source-lookup.json", encoding="utf-8")).get("xphb", {})
    por_classe: dict[str, list[str]] = {}
    saida = []
    for s in todas:
        if s.get("source") != "XPHB":
            continue
        info = busca.get(s["name"].lower(), {})
        classes_da_magia = sorted((info.get("class", {}).get("XPHB") or {}).keys())
        for c in classes_da_magia:
            por_classe.setdefault(c, []).append(s["name"])
        tempo = s.get("time", [{}])[0]
        alcance = s.get("range", {})
        dist = alcance.get("distance", {})
        comp = s.get("components", {})
        dur = s.get("duration", [{}])[0]
        saida.append({
            "nome": s["name"], "nivel": s["level"], "escola": ESCOLAS.get(s.get("school"), ""),
            "srd": bool(s.get("srd52")),
            "tempo": f"{tempo.get('number', 1)} {tempo.get('unit', '')}".strip(),
            "alcance": f"{dist.get('amount', '')} {dist.get('type', '')}".strip() or alcance.get("type", ""),
            "componentes": "".join(k.upper() for k in ("v", "s", "m") if comp.get(k)),
            "duracao": dur.get("type", "") + (f" {dur['duration']['amount']} {dur['duration']['type']}" if dur.get("duration") else ""),
            "concentracao": bool(dur.get("concentration")),
            "ritual": bool(s.get("meta", {}).get("ritual")),
            "classes": classes_da_magia,
            "texto": (entradas(s.get("entries")) + ("\n" + entradas(s.get("entriesHigherLevel")) if s.get("entriesHigherLevel") else ""))
            if s.get("srd52") else "",
        })
    return sorted(saida, key=lambda x: (x["nivel"], x["nome"])), por_classe


def itens(base: Path) -> tuple[list[dict], list[dict]]:
    dados = json.load(open(base / "items-base.json", encoding="utf-8"))
    propriedades = {"F": "acuidade", "L": "leve", "H": "pesada", "R": "alcance", "T": "arremesso",
                    "2H": "duas mãos", "V": "versátil", "A": "munição", "LD": "recarga"}
    armas, armaduras = [], []
    for i in dados["baseitem"]:
        if not i.get("srd52"):
            continue
        if i.get("weapon") and i.get("dmg1"):
            props = []
            for p in i.get("property", []):
                codigo = (p.get("uid") or p.get("property", "")) if isinstance(p, dict) else p
                props.append(propriedades.get(codigo.split("|")[0], codigo.split("|")[0]))
            armas.append({
                "nome": i["name"], "categoria": i.get("weaponCategory", ""),
                "distancia": i.get("type", "").startswith("R"), "dano": i["dmg1"], "dano_versatil": i.get("dmg2", ""),
                "tipo_dano": DANO.get(i.get("dmgType", ""), ""), "propriedades": props,
                "maestria": [(m if isinstance(m, str) else m.get("uid", "")).split("|")[0] for m in i.get("mastery", [])],
            })
        elif i.get("armor") or i.get("type", "").startswith("S|"):
            tipo = i.get("type", "").split("|")[0]
            armaduras.append({"nome": i["name"], "ca": i.get("ac", 2), "forca_minima": int(i.get("strength") or 0),
                              "desvantagem_furtividade": bool(i.get("stealth")),
                              "tipo": {"LA": "leve", "MA": "média", "HA": "pesada", "S": "escudo"}.get(tipo, tipo)})
    return sorted(armas, key=lambda a: a["nome"]), sorted(armaduras, key=lambda a: ({"leve": 0, "média": 1, "pesada": 2, "escudo": 3}.get(a["tipo"], 4), a["ca"]))


def opcoes_de_classe(base: Path) -> dict:
    """Invocações do Bruxo e Metamagias do Feiticeiro (nomes; texto se SRD)."""
    dados = json.load(open(base / "optionalfeatures.json", encoding="utf-8"))
    saida = {"invocacoes": [], "metamagias": [], "manobras": []}
    for o in dados["optionalfeature"]:
        if o.get("source") != "XPHB":
            continue
        nivel = 1
        for p in o.get("prerequisite") or []:
            nivel = max(nivel, (p.get("level") or {}).get("level", 1) if isinstance(p.get("level"), dict) else 1)
        item = {"nome": o["name"], "nivel_minimo": nivel, "srd": bool(o.get("srd52")), "texto": texto_se_srd(o)}
        if "EI" in o["featureType"]:
            saida["invocacoes"].append(item)
        elif "MM" in o["featureType"]:
            saida["metamagias"].append(item)
        elif "MV:B" in o["featureType"]:
            saida["manobras"].append(item)
    for k in saida:
        saida[k].sort(key=lambda x: (x["nivel_minimo"], x["nome"]))
    return saida


CATEGORIAS = {"O": "Origem", "G": "Geral", "FS": "Estilo de Luta", "FS:P": "Estilo de Luta", "FS:R": "Estilo de Luta",
              "EB": "Dádiva Épica"}


def main(origem: str, destino: str) -> None:
    base = Path(origem)
    talentos_dados = json.load(open(base / "feats.json", encoding="utf-8"))
    talentos = {}
    for f in talentos_dados["feat"]:
        if f.get("source") not in FONTES:
            continue
        nivel = 1
        for p in f.get("prerequisite") or []:
            if isinstance(p.get("level"), int):
                nivel = max(nivel, p["level"])
            elif isinstance(p.get("level"), dict):
                nivel = max(nivel, p["level"].get("level", 1))
        talentos[f["name"].lower()] = {
            "nome": f["name"], "fonte": f["source"], "srd": bool(f.get("srd52")),
            "categoria": CATEGORIAS.get(f.get("category", ""), f.get("category", "") or "Dragonlance"),
            "nivel_minimo": nivel, "repetivel": bool(f.get("repeatable")),
            "texto": texto_se_srd(f),
        }
    lista_magias, por_classe = magias(base)
    _NOMES_MAGIAS.update({m["nome"].lower(): m["nome"] for m in lista_magias})
    armas, armaduras = itens(base)
    dados = {
        "licenca": (
            "This work includes material from the System Reference Document 5.2 (\"SRD 5.2\") by Wizards of the "
            "Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative "
            "Commons Attribution 4.0 International License, available at "
            "https://creativecommons.org/licenses/by/4.0/legalcode."
        ),
        "nota": ("Opções fora do SRD (Livro do Jogador 2024 e Dragonlance) trazem só dados mecânicos, "
                 "sem o texto do livro."),
        "classes": classes(base, por_classe),
        "especies": especies(base),
        "antecedentes": antecedentes(base, talentos),
        "talentos": sorted(talentos.values(), key=lambda t: (t["categoria"], t["nome"])),
        "magias": lista_magias,
        "armas": armas,
        "armaduras": armaduras,
        **opcoes_de_classe(base),
    }
    Path(destino).write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{destino}: {len(dados['classes'])} classes, "
          f"{sum(len(c['subclasses']) for c in dados['classes'])} subclasses, {len(dados['especies'])} espécies, "
          f"{len(dados['antecedentes'])} antecedentes, {len(dados['magias'])} magias, {len(armas)} armas, "
          f"{len(armaduras)} armaduras, {len(dados['talentos'])} talentos, {len(dados['invocacoes'])} invocações, "
          f"{len(dados['metamagias'])} metamagias, {len(dados['manobras'])} manobras; {Path(destino).stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
