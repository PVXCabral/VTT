// Motor de criação de personagem de D&D 2024 (5.5): das escolhas (espécie,
// antecedente, classe, subclasse, atributos, melhorias, opções de classe,
// equipamento e magias) calcula a ficha inteira. Dados em dnd2024.json.
"use strict";

const Criador = (() => {
  const ATR = { for: "Força", des: "Destreza", con: "Constituição", int: "Inteligência", sab: "Sabedoria", car: "Carisma" };
  const ATR_EN = { for: "STR", des: "DEX", con: "CON", int: "INT", sab: "WIS", car: "CHA" };
  const PADRAO = [15, 14, 13, 12, 10, 8];
  const CUSTO = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  const mod = (v) => Math.floor((v - 10) / 2);
  const RECURSOS_PT = { Rages: "Fúria", "Channel Divinity": "Canalizar Divindade", "Wild Shape": "Forma Selvagem",
    "Second Wind": "Retomar o Fôlego", "Focus Points": "Pontos de Foco", "Sorcery Points": "Pontos de Feitiçaria" };

  // Linhagens e ancestralidades das espécies de 2024 (escolha feita na criação).
  const LINHAGENS = {
    Dragonborn: { rotulo: "Ancestralidade dracônica", opcoes: {
      Black: "ácido", Blue: "elétrico", Brass: "fogo", Bronze: "elétrico", Copper: "ácido",
      Gold: "fogo", Green: "veneno", Red: "fogo", Silver: "frio", White: "frio" } },
    Elf: { rotulo: "Linhagem élfica", opcoes: { Drow: "", "High Elf": "", "Wood Elf": "" } },
    Gnome: { rotulo: "Linhagem gnômica", opcoes: { "Forest Gnome": "", "Rock Gnome": "" } },
    Goliath: { rotulo: "Ancestralidade gigante", opcoes: {
      "Cloud's Jaunt": "", "Fire's Burn": "", "Frost's Chill": "", "Hill's Tumble": "", "Stone's Endurance": "", "Storm's Thunder": "" } },
    Tiefling: { rotulo: "Legado ínfero", opcoes: { Abyssal: "", Chthonic: "", Infernal: "" } },
  };
  const ESTILO_DE_LUTA = { Fighter: 1, Paladin: 2, Ranger: 2 };
  // Escolhas de subclasse que não vêm em listas do 5etools (nomes das opções de 2024).
  const ESCOLHAS_DE_SUBCLASSE = {
    Hunter: [
      { id: "presa", nivel: 3, rotulo: "Hunter's Prey", opcoes: ["Colossus Slayer", "Horde Breaker"] },
      { id: "taticas", nivel: 7, rotulo: "Defensive Tactics", opcoes: ["Escape the Horde", "Multiattack Defense"] },
    ],
    "Beast Master": [{ id: "companheiro", nivel: 3, rotulo: "Primal Companion", opcoes: ["Beast of the Land", "Beast of the Sea", "Beast of the Sky"] }],
    "Path of the Wild Heart": [{ id: "aspecto", nivel: 6, rotulo: "Aspect of the Wilds", opcoes: ["Owl", "Panther", "Salmon"] }],
    "Draconic Sorcery": [{ id: "afinidade", nivel: 6, rotulo: "Elemental Affinity", opcoes: ["Acid", "Cold", "Fire", "Lightning", "Poison"] }],
    "Circle of the Land": [{ id: "terra", nivel: 3, rotulo: "Tipo de terra (Circle Spells)", opcoes: ["Arid Land", "Polar Land", "Temperate Land", "Tropical Land"] }],
  };
  // Perícias extras de subclasse: College of Lore (3 quaisquer), Battle Master (1 da lista do Guerreiro).
  const PERICIAS_DE_SUBCLASSE = { "College of Lore": { quantidade: 3, todas: true }, "Battle Master": { quantidade: 1, todas: false } };

  function padrao(ficha) {
    return {
      especie: "", linhagem: "", pericias_especie: [], antecedente: "",
      personalizado: { nome: "", atributos: [], pericias: [], ferramenta: "", talento: "" }, bonus: { tipo: "2+1", mais2: "", mais1: "", tres: [] },
      classe: "", subclasse: "",
      metodo: "padrao", base: { for: 8, des: 8, con: 8, int: 8, sab: 8, car: 8 },
      melhorias: [], talento_extra: "", estilo_de_luta: "", pericias_classe: [], especialidades: [],
      maestrias: [], invocacoes: [], metamagias: [],
      armadura: "", escudo: false, armas: [], magias: [],
      manobras: [], sub_escolhas: {}, magias_extra: [], pericias_sub: [], ferramenta_sub: "", estilo_de_luta_2: "",
      ...(ficha?.criacao || {}),
    };
  }

  const achar = (lista, nome) => (lista || []).find((x) => x.nome === nome);
  const PERSONALIZADO = "__personalizado__";

  // Antecedente personalizado (regra de 2024): três atributos, um talento de
  // origem, duas perícias, uma ferramenta e 50 PO de equipamento.
  function antecedenteDe(c, dados) {
    if (c.antecedente !== PERSONALIZADO) return achar(dados.antecedentes, c.antecedente);
    const p = c.personalizado || {};
    const talento = achar(dados.talentos, p.talento);
    return {
      nome: p.nome || "Custom Background", nome_pt: p.nome || "Antecedente personalizado", personalizado: true,
      atributos: (p.atributos || []).slice(0, 3), pericias: (p.pericias || []).slice(0, 2),
      ferramentas: p.ferramenta ? [p.ferramenta] : [], idiomas_extras: 0,
      talento: p.talento || "", talento_texto: talento?.texto || "",
      equipamento: "Equipamento à escolha no valor de 50 PO (ou 50 PO).",
    };
  }

  function nivelMaxMagia(cls, n) {
    if (!cls?.conjuracao) return 0;
    if (cls.pacto) return cls.pacto.nivel[n - 1] || 0;
    let max = 0;
    (cls.espacos?.[n - 1] || []).forEach((v, i) => { if (v > 0) max = i + 1; });
    return max;
  }

  // Quantas escolhas a classe dá até o nível n.
  // A subclasse escolhida, se o nível já permite (nível 3).
  const subclasseDe = (cls, n, c) => (cls && c && n >= 3 ? achar(cls.subclasses, c.subclasse) : null);

  const acumulado = (progressao, n) => Object.entries(progressao || {}).reduce((v, [nv, q]) => (+nv <= n ? Math.max(v, +q) : v), 0);

  function contagens(cls, n, dados, c) {
    const nivelDe = (nome) => (cls?.caracteristicas.find((f) => f.nome === nome)?.niveis || []).filter((l) => l <= n);
    const sub = subclasseDe(cls, n, c);
    const conjSub = !cls?.conjuracao ? sub?.conjuracao : null;
    let circulo = nivelMaxMagia(cls, n);
    if (conjSub) (conjSub.espacos?.[n - 1] || []).forEach((v, i) => { if (v > 0) circulo = Math.max(circulo, i + 1); });
    const listaClasse = conjSub ? achar(dados?.classes, conjSub.lista) : cls;
    const opcaoManobras = (sub?.opcoes || []).find((o) => o.tipo === "MV:B");
    const estilosExtras = (sub?.talentos || []).filter((t) => t.categoria === "Estilo de Luta").reduce((q, t) => q + acumulado(t.progressao, n), 0);
    const melhorias = nivelDe("Ability Score Improvement");
    const epico = nivelDe("Epic Boon");
    let metamagias = 0;
    for (const l of nivelDe("Metamagic")) metamagias += 2;
    return {
      melhorias: [...melhorias.map((l) => ({ nivel: l, epico: false })), ...epico.map((l) => ({ nivel: l, epico: true }))],
      especialidades: nivelDe("Expertise").length * 2,
      estilo: cls && ESTILO_DE_LUTA[cls.nome] && n >= ESTILO_DE_LUTA[cls.nome],
      maestrias: +cls?.colunas?.["Weapon Mastery"]?.[n - 1] || 0,
      invocacoes: +cls?.colunas?.Invocations?.[n - 1] || 0,
      metamagias,
      truques: conjSub ? conjSub.truques?.[n - 1] || 0 : cls?.truques?.[n - 1] || 0,
      preparadas: conjSub ? conjSub.preparadas?.[n - 1] || 0 : cls?.magias_preparadas?.[n - 1] || 0,
      circulo,
      conjurador: !!(cls?.conjuracao || conjSub),
      lista_magias: (cls?.conjuracao || conjSub) ? listaClasse?.lista_de_magias || [] : [],
      sub, conjSub,
      manobras: acumulado(opcaoManobras?.progressao, n),
      estilos_extras: estilosExtras,
      escolhas_sub: (ESCOLHAS_DE_SUBCLASSE[sub?.nome] || []).filter((e) => e.nivel <= n),
      pericias_sub: sub ? PERICIAS_DE_SUBCLASSE[sub.nome] || null : null,
      magias_escolha: (sub?.magias_escolha || []).filter((e) => e.nivel <= n),
      dados,
    };
  }

  function bonusDoAntecedente(c, permitidos) {
    const b = { for: 0, des: 0, con: 0, int: 0, sab: 0, car: 0 };
    if (permitidos) {
      const ok = (a) => permitidos.includes(a);
      c = { bonus: { ...c.bonus, mais2: ok(c.bonus.mais2) ? c.bonus.mais2 : "", mais1: ok(c.bonus.mais1) ? c.bonus.mais1 : "",
        tres: (c.bonus.tres || []).filter(ok) } };
    }
    if (c.bonus.tipo === "1+1+1") for (const a of c.bonus.tres || []) b[a] += 1;
    else { if (c.bonus.mais2) b[c.bonus.mais2] += 2; if (c.bonus.mais1) b[c.bonus.mais1] += 1; }
    return b;
  }

  function atributos(c, n, cls) {
    const ant = bonusDoAntecedente(c, c.antecedente === PERSONALIZADO ? (c.personalizado?.atributos || []) : null);
    const a = {};
    for (const k of Object.keys(ATR)) a[k] = Math.min(20, (+c.base[k] || 8) + ant[k]);
    const ct = contagens(cls, n);
    ct.melhorias.forEach((m, i) => {
      const e = c.melhorias[i];
      if (!e) return;
      const teto = m.epico ? 30 : 20;
      if (e.tipo === "+2" && e.a) a[e.a] = Math.min(teto, a[e.a] + 2);
      if (e.tipo === "+1+1") { if (e.a) a[e.a] = Math.min(teto, a[e.a] + 1); if (e.b) a[e.b] = Math.min(teto, a[e.b] + 1); }
      // Talentos de 2024 costumam dar +1 num atributo; o jogador escolhe qual.
      if (e.tipo === "talento" && e.a) a[e.a] = Math.min(teto, a[e.a] + 1);
    });
    return a;
  }

  function talentosEscolhidos(c, n, cls, dados) {
    const ant = antecedenteDe(c, dados);
    const lista = [];
    if (ant?.talento) lista.push({ nome: ant.talento, origem: "antecedente" });
    if (c.especie === "Human" && c.talento_extra) lista.push({ nome: c.talento_extra, origem: "Humano (Versátil)" });
    if (contagens(cls, n).estilo && c.estilo_de_luta) lista.push({ nome: c.estilo_de_luta, origem: "estilo de luta" });
    if (contagens(cls, n, dados, c).estilos_extras && c.estilo_de_luta_2) lista.push({ nome: c.estilo_de_luta_2, origem: "estilo de luta adicional" });
    contagens(cls, n).melhorias.forEach((m, i) => {
      const e = c.melhorias[i];
      if (e?.tipo === "talento" && e.talento) lista.push({ nome: e.talento, origem: `nível ${m.nivel}` });
    });
    return lista;
  }

  const temTalento = (lista, nome) => lista.some((t) => t.nome.split(" (")[0] === nome);

  // "Martial weapons that have the Finesse or Light property": basta uma das duas.
  function proficienteComArma(cls, w) {
    return (cls?.armas || []).some((a) => {
      const t = a.toLowerCase();
      if (!t.includes(w.categoria)) return false;
      const exige = [t.includes("finesse") && "acuidade", t.includes("light") && "leve"].filter(Boolean);
      return !exige.length || exige.some((p) => w.propriedades.includes(p));
    });
  }

  // ---------- personagem aleatório ----------
  const NOMES = ["Aldric", "Brienne", "Caelan", "Dara", "Eldon", "Fiora", "Garrick", "Hesper", "Ilsa", "Jorin", "Kaela", "Lorcan",
    "Maelis", "Nerys", "Orrin", "Perrin", "Quenna", "Rurik", "Sable", "Tamsin", "Ulric", "Vesna", "Wren", "Yorik", "Zarina",
    "Thalia", "Bram", "Corwin", "Isolde", "Merrick", "Lyra", "Darian", "Seren", "Tobin", "Elowen", "Kestrel"];
  const FERRAMENTAS_ARTESAO = ["Smith's Tools", "Carpenter's Tools", "Leatherworker's Tools", "Mason's Tools", "Tinker's Tools", "Cook's Utensils"];
  const sorteio = (lista) => lista[Math.floor(Math.random() * lista.length)];
  function embaralhar(lista) {
    const a = [...lista];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const alguns = (lista, q) => embaralhar(lista).slice(0, Math.max(0, q));

  // Gera escolhas completas e válidas para a classe no nível n: espécie, antecedente,
  // atributos (conjunto padrão pelos atributos principais), subclasse, perícias,
  // melhorias, opções de classe e subclasse, equipamento e magias.
  function aleatoria(classe, n, dados) {
    const cls = achar(dados.classes, classe);
    // Classes com armas marciais priorizam o atributo de combate (Paladino: FOR antes de CAR).
    const deCombate = cls.atributo_principal.filter((a) => a === "for" || a === "des");
    const temMarcial = cls.armas.some((a) => /^martial/i.test(a));
    const principal = temMarcial && deCombate.length ? sorteio(deCombate) : cls.atributo_principal.length ? sorteio(cls.atributo_principal) : "con";
    const secundario = cls.atributo_principal.find((a) => a !== principal) || (cls.conjuracao && cls.conjuracao !== principal ? cls.conjuracao : "des");
    const c = { ...padrao(null), classe, metodo: "padrao" };
    const ordem = [...new Set([principal, secundario, "con", "des", "sab", "for", "int", "car"])];
    ordem.forEach((a, i) => (c.base[a] = PADRAO[i]));

    const esp = sorteio(dados.especies);
    c.especie = esp.nome;
    if (LINHAGENS[esp.nome]) c.linhagem = sorteio(Object.keys(LINHAGENS[esp.nome].opcoes));
    // Antecedente que favoreça o atributo principal, quando houver.
    const bons = dados.antecedentes.filter((b) => b.atributos.includes(principal));
    const ant = sorteio(bons.length ? bons : dados.antecedentes);
    c.antecedente = ant.nome;
    const mais2 = ant.atributos.includes(principal) ? principal : sorteio(ant.atributos);
    const mais1 = [secundario, "con", ...ant.atributos].find((a) => a !== mais2 && ant.atributos.includes(a));
    c.bonus = { tipo: "2+1", mais2, mais1, tres: [] };
    if (esp.pericias_escolha?.quantidade) c.pericias_especie = alguns(esp.pericias_escolha.de.filter((p) => !ant.pericias.includes(p)), esp.pericias_escolha.quantidade);
    if (esp.nome === "Human") c.talento_extra = sorteio(dados.talentos.filter((t) => t.categoria === "Origem" && !ant.talento.startsWith(t.nome))).nome;

    if (n >= 3) c.subclasse = sorteio(cls.subclasses).nome;
    const jaTem = new Set([...ant.pericias, ...c.pericias_especie]);
    c.pericias_classe = alguns(cls.pericias_escolha.de.filter((p) => !jaTem.has(p)), cls.pericias_escolha.quantidade);

    let ct = contagens(cls, n, dados, c);
    // Melhorias: +2 no principal até 20, depois no secundário e em CON.
    const atual = atributos(c, n, cls);
    c.melhorias = ct.melhorias.map((m) => {
      const alvo = [principal, secundario, "con", "des"].find((a) => atual[a] <= (m.epico ? 28 : 18)) || principal;
      atual[alvo] += 2;
      return { tipo: "+2", a: alvo, b: "", talento: "" };
    });
    const treinadas = [...new Set([...jaTem, ...c.pericias_classe])];
    c.especialidades = alguns(treinadas, ct.especialidades);
    if (ct.estilo) c.estilo_de_luta = sorteio(dados.talentos.filter((t) => t.categoria === "Estilo de Luta")).nome;
    c.invocacoes = alguns(dados.invocacoes.filter((x) => x.nivel_minimo <= n).map((x) => x.nome), ct.invocacoes);
    c.metamagias = alguns(dados.metamagias.map((x) => x.nome), ct.metamagias);

    // Subclasse
    if (ct.sub) {
      c.sub_escolhas = Object.fromEntries(ct.escolhas_sub.map((e) => [e.id, sorteio(e.opcoes)]));
      if (ct.pericias_sub) {
        const opcoes = (ct.pericias_sub.todas ? Object.keys(Regras.PER) : cls.pericias_escolha.de).filter((p) => !treinadas.includes(p));
        c.pericias_sub = alguns(opcoes, ct.pericias_sub.quantidade);
      }
      if (ct.sub.nome === "Battle Master") c.ferramenta_sub = sorteio(FERRAMENTAS_ARTESAO);
      c.manobras = alguns(dados.manobras.map((m) => m.nome), ct.manobras);
      if (ct.estilos_extras) c.estilo_de_luta_2 = sorteio(dados.talentos.filter((t) => t.categoria === "Estilo de Luta" && t.nome !== c.estilo_de_luta)).nome;
      ct = contagens(cls, n, dados, c);
      const jaTemMagia = new Set(magiasDaSubclasse(ct.sub, n, c));
      c.magias_extra = ct.magias_escolha.map((e) => {
        const escolhidas = alguns(opcoesDeMagiaExtra(e, dados, Math.max(ct.circulo, 1)).map((s) => s.nome).filter((x) => !jaTemMagia.has(x)), e.quantidade);
        escolhidas.forEach((x) => jaTemMagia.add(x));
        return escolhidas;
      });
    }

    // Equipamento: armas que combinam com o atributo principal; a melhor armadura com proficiência.
    const marcial = cls.armas.some((a) => a.toLowerCase() === "martial");
    const lutaComMagia = !!cls.conjuracao && !marcial && !["for", "des"].includes(principal);
    const usaDes = principal === "des";
    // Armas de fogo (Musket, Pistol) só entram se a mesa usar; fora do sorteio.
    const armas = dados.armas.filter((w) => proficienteComArma(cls, w) && !["Musket", "Pistol"].includes(w.nome));
    const corpo = armas.filter((w) => !w.distancia && (usaDes ? w.propriedades.includes("acuidade") : true));
    const melhor = (lista) => embaralhar(lista).sort((a, b) => parseInt(b.dano.split("d")[1] || 0) - parseInt(a.dano.split("d")[1] || 0))[0];
    const duasMaos = !usaDes && marcial && Math.random() < 0.5;
    let escolhaArmas;
    if (lutaComMagia) {
      // Conjuradores: arma simples leve e uma besta ou funda.
      const pref = cls.nome === "Cleric" ? ["Mace", "Warhammer"] : cls.nome === "Druid" ? ["Quarterstaff", "Sickle"] : ["Quarterstaff", "Dagger"];
      escolhaArmas = [sorteio(pref.filter((x) => armas.some((w) => w.nome === x))), armas.some((w) => w.nome === "Light Crossbow") ? "Light Crossbow" : "Sling"];
    } else {
      const corpoAcorpo = duasMaos ? melhor(corpo.filter((w) => w.propriedades.includes("duas mãos"))) || melhor(corpo)
        : melhor(corpo.filter((w) => !w.propriedades.includes("duas mãos"))) || melhor(corpo);
      // Quem usa Força leva arma de arremesso; quem usa Destreza, arco ou besta.
      const aDistancia = usaDes ? melhor(armas.filter((w) => w.distancia)) : sorteio(armas.filter((w) => w.propriedades.includes("arremesso") && !w.distancia));
      escolhaArmas = [corpoAcorpo?.nome, aDistancia?.nome];
    }
    c.armas = [...new Set(escolhaArmas.filter(Boolean))];
    c.maestrias = c.armas.slice(0, ct.maestrias);
    if (ct.maestrias > c.maestrias.length) c.maestrias = c.armas;
    const prof = cls.armaduras.join(" ").toLowerCase();
    const temProf = (a) => prof.includes({ leve: "light", média: "medium", pesada: "heavy" }[a.tipo] || "x");
    const forca = atributos(c, n, cls).for;
    // Armaduras compráveis como equipamento inicial; furtividade só pesa para quem não usa armadura pesada.
    const iniciais = ["Leather Armor", "Studded Leather Armor", "Hide Armor", "Chain Shirt", "Scale Mail", "Chain Mail"];
    const usaPesada = prof.includes("heavy");
    const candidatas = dados.armaduras.filter((a) => iniciais.includes(a.nome) && temProf(a) && forca >= (a.forca_minima || 0)
      && (usaPesada || !a.desvantagem_furtividade));
    const dex = mod(atributos(c, n, cls).des);
    const caDe = (a) => a.ca + (a.tipo === "leve" ? dex : a.tipo === "média" ? Math.min(2, dex) : 0);
    const semArmadura = cls.nome === "Barbarian" || cls.nome === "Monk" || c.subclasse === "Draconic Sorcery";
    const escolhida = semArmadura ? null : [...candidatas].sort((a, b) => caDe(b) - caDe(a))[0];
    c.armadura = escolhida?.nome || "";
    c.escudo = prof.includes("shield") && !duasMaos && !usaDes && cls.nome !== "Monk";

    // Magias: os limites de truques e preparadas, da lista da classe (ou subclasse).
    if (ct.conjurador) {
      const sempre = magiasDaSubclasse(ct.sub, n, c);
      const lista = dados.magias.filter((s) => ct.lista_magias.includes(s.nome) && s.nivel <= ct.circulo && !sempre.includes(s.nome));
      c.magias = [
        ...alguns(lista.filter((s) => s.nivel === 0).map((s) => s.nome), ct.truques),
        ...alguns(lista.filter((s) => s.nivel > 0).map((s) => s.nome), ct.preparadas),
      ];
    }
    return { escolhas: c, nome: sorteio(NOMES) };
  }

  // Magias que a subclasse dá sempre preparadas até o nível n (inclui o tipo de terra).
  function magiasDaSubclasse(sub, n, c) {
    if (!sub) return [];
    let grupos = sub.magias_sempre ? [{ por_nivel: sub.magias_sempre }] : [];
    if (sub.magias_grupos) {
      grupos = sub.magias_grupos_modo === "escolha"
        ? sub.magias_grupos.filter((g) => g.nome === c.sub_escolhas?.terra)
        : sub.magias_grupos;
    }
    return [...new Set(grupos.flatMap((g) => g.por_nivel.filter((p) => p.nivel <= n).flatMap((p) => p.magias)))];
  }

  // Magias que a subclasse deixa escolher (Magical Discoveries, Savant do Mago).
  function opcoesDeMagiaExtra(escolha, dados, circulo) {
    return dados.magias.filter((s) => escolha.niveis.includes(s.nivel) && s.nivel <= Math.max(circulo, 0)
      && escolha.classes.some((cl) => s.classes.includes(cl)) && (!escolha.escola || s.escola === escolha.escola));
  }

  // Monta a ficha a partir das escolhas, preservando o que muda em jogo.
  function aplicar(ficha, c, dados) {
    const cls = achar(dados.classes, c.classe);
    const esp = achar(dados.especies, c.especie);
    const ant = antecedenteDe(c, dados);
    const n = Math.max(1, Math.min(20, +ficha.nivel || 1));
    const f = structuredClone(ficha);
    f.modo = "regras";
    f.criacao = structuredClone(c);
    f.atributos = atributos(c, n, cls);
    const m = (k) => mod(f.atributos[k]);
    const prof = 2 + Math.floor((n - 1) / 4);
    const sub = cls && n >= 3 ? achar(cls.subclasses, c.subclasse) : null;
    const talentos = talentosEscolhidos(c, n, cls, dados);
    const ct = contagens(cls, n, dados, c);

    f.especie = esp ? esp.nome_pt + (c.linhagem ? ` — ${c.linhagem}` : "") : "";
    f.classe = cls ? `${cls.nome_pt} (${cls.nome})` : "";
    f.subclasse = sub ? sub.nome : "";
    f.antecedente = !ant ? "" : ant.personalizado ? (c.personalizado?.nome ? `${c.personalizado.nome} (personalizado)` : "Antecedente personalizado")
      : `${ant.nome_pt} (${ant.nome})`;

    // Pontos de vida
    if (cls) {
      const d = cls.dado_de_vida;
      const pvAntes = f.pv_max;
      const porNivel = (c.especie === "Dwarf" ? 1 : 0) + (temTalento(talentos, "Tough") ? 2 : 0)
        + (cls.nome === "Sorcerer" && sub?.nome === "Draconic Sorcery" ? 1 : 0);
      f.dado_de_vida = "d" + d;
      f.pv_max = Math.max(1, d + m("con") + (n - 1) * (d / 2 + 1 + m("con")) + porNivel * n);
      if (!pvAntes || f.pv_atual === pvAntes || f.pv_atual > f.pv_max) f.pv_atual = f.pv_max;
      // Dados de vida restantes acompanham a mudança de nível (gastos continuam gastos).
      const nivelAntes = ficha.nivel_aplicado || 0;
      if (!nivelAntes || f.dados_de_vida_restantes == null) f.dados_de_vida_restantes = n;
      else f.dados_de_vida_restantes = Math.max(0, Math.min(n, f.dados_de_vida_restantes + (n - nivelAntes)));
      f.nivel_aplicado = n;
      f.salvaguardas_proficientes = [...cls.salvaguardas];
    }

    // Perícias e especialidades
    const pericias = new Set([...(ant?.pericias || []), ...c.pericias_classe, ...c.pericias_especie,
      ...(ct.pericias_sub ? (c.pericias_sub || []).slice(0, ct.pericias_sub.quantidade) : [])]);
    f.pericias_proficientes = [...pericias];
    f.pericias_especialista = c.especialidades.filter((p) => pericias.has(p)).slice(0, ct.especialidades);

    f.deslocamento = esp ? `${((esp.deslocamento_pes + (c.linhagem === "Wood Elf" ? 5 : 0)) / 5) * 1.5} m`.replace(".", ",") : f.deslocamento;
    f.bonus_iniciativa_extra = temTalento(talentos, "Alert") ? prof : 0;

    // Classe de Armadura
    const arm = achar(dados.armaduras, c.armadura);
    let ca;
    if (arm) ca = arm.ca + (arm.tipo === "leve" ? m("des") : arm.tipo === "média" ? Math.min(2, m("des")) : 0);
    else if (cls?.nome === "Barbarian") ca = 10 + m("des") + m("con");
    else if (cls?.nome === "Monk" && !c.escudo) ca = 10 + m("des") + m("sab");
    else if (sub?.nome === "Draconic Sorcery") ca = 10 + m("des") + m("car");
    else ca = 10 + m("des");
    if (arm && temTalento(talentos, "Defense")) ca += 1;
    f.ca = ca + (c.escudo ? 2 : 0);

    // Ataques: desarmado + armas escolhidas
    const proficiente = (w) => proficienteComArma(cls, w);
    const ataques = [];
    const artes = cls?.nome === "Monk" ? cls.colunas["Martial Arts"]?.[n - 1] : null;
    ataques.push({ nome: "Unarmed Strike", atributo: artes && m("des") > m("for") ? "des" : "for", proficiente: true, bonus_extra: 0,
      dano: artes || "1", soma_atributo_no_dano: true, tipo_dano: "concussão", notas: artes ? "Artes Marciais" : "" });
    for (const nome of c.armas) {
      const w = achar(dados.armas, nome);
      if (!w) continue;
      const atributo = w.distancia ? "des" : w.propriedades.includes("acuidade") ? (m("des") > m("for") ? "des" : "for") : "for";
      const notas = [w.propriedades.join(", "), w.dano_versatil ? `versátil ${w.dano_versatil}` : "",
        c.maestrias.includes(nome) && w.maestria.length ? `maestria: ${w.maestria.join(", ")}` : ""].filter(Boolean).join("; ");
      ataques.push({ nome: w.nome, atributo, proficiente: proficiente(w), bonus_extra: w.distancia && temTalento(talentos, "Archery") ? 2 : 0,
        dano: w.dano, soma_atributo_no_dano: true, tipo_dano: w.tipo_dano, notas });
    }
    f.ataques = ataques;

    // Conjuração
    const sempre = magiasDaSubclasse(ct.sub, n, c);
    const extras = ct.magias_escolha.flatMap((e, i) => (c.magias_extra?.[i] || []).slice(0, e.quantidade).map((nome) => ({ nome, preparada: e.preparada })));
    if (ct.conjurador) {
      f.conjuracao.atributo = cls.conjuracao || ct.conjSub.atributo;
      const max = Array(9).fill(0);
      if (cls.pacto) { const nv = cls.pacto.nivel[n - 1]; if (nv) max[nv - 1] = cls.pacto.espacos[n - 1]; }
      else ((cls.conjuracao ? cls.espacos : ct.conjSub.espacos)?.[n - 1] || []).forEach((v, i) => (max[i] = v));
      f.conjuracao.espacos_max = max;
      f.conjuracao.espacos_usados = (f.conjuracao.espacos_usados || Array(9).fill(0)).map((u, i) => Math.min(u || 0, max[i]));
    } else {
      f.conjuracao = { atributo: null, espacos_max: Array(9).fill(0), espacos_usados: Array(9).fill(0), magias: "" };
    }
    const porNivel = {};
    if (ct.conjurador) for (const nome of c.magias) {
      const s = achar(dados.magias, nome);
      if (s && ct.lista_magias.includes(s.nome) && s.nivel <= ct.circulo && !sempre.includes(s.nome)) (porNivel[s.nivel] ||= []).push(s.nome);
    }
    const linhas = Object.keys(porNivel).sort().map((k) => `${k === "0" ? "Truques" : `${k}º círculo`}: ${porNivel[k].join(", ")}`);
    const sempreTodas = [...sempre, ...extras.filter((x) => x.preparada).map((x) => x.nome)];
    if (sempreTodas.length) linhas.push(`Sempre preparadas (${ct.sub?.nome || "subclasse"}): ${sempreTodas.join(", ")}`);
    const grimorio = extras.filter((x) => !x.preparada).map((x) => x.nome);
    if (grimorio.length) linhas.push(`Grimório, grátis pela escola: ${grimorio.join(", ")}`);
    f.conjuracao.magias = linhas.join("\n");
    f.magias_lista = [...new Set([...Object.values(porNivel).flat(), ...sempreTodas, ...grimorio])];

    // Recursos (os criados à mão continuam)
    const gerados = [];
    if (cls) {
      for (const [col, rec] of Object.entries(cls.recuperacao || {})) {
        const v = +cls.colunas[col]?.[n - 1] || 0;
        if (v > 0) gerados.push({ nome: RECURSOS_PT[col] || col, maximo: v, recupera: rec });
      }
      if (cls.nome === "Bard") gerados.push({ nome: "Inspiração de Bardo", maximo: Math.max(1, m("car")), recupera: n >= 5 ? "curto" : "longo" });
      if (cls.nome === "Sorcerer") gerados.push({ nome: "Feitiçaria Inata", maximo: 2, recupera: "longo" });
      if (cls.nome === "Wizard") gerados.push({ nome: "Recuperação Arcana", maximo: 1, recupera: "longo" });
      if (cls.nome === "Paladin") gerados.push({ nome: "Cura pelas Mãos (PV)", maximo: 5 * n, recupera: "longo" });
      if (cls.nome === "Fighter" && n >= 2) gerados.push({ nome: "Surto de Ação", maximo: n >= 17 ? 2 : 1, recupera: "curto" });
      if (cls.nome === "Cleric" || cls.nome === "Paladin") { /* Canalizar Divindade vem da tabela */ }
    }
    if (ct.sub?.nome === "Battle Master") {
      gerados.push({ nome: `Dados de Superioridade (d${n >= 18 ? 12 : n >= 10 ? 10 : 8})`, maximo: n >= 15 ? 6 : n >= 7 ? 5 : 4, recupera: "curto" });
    }
    const tamanho = ct.sub?.tabela?.find((t) => /Die Size/.test(t.rotulo))?.valores[n - 1];
    const numero = ct.sub?.tabela?.find((t) => /Number/.test(t.rotulo))?.valores[n - 1];
    if (tamanho && numero) gerados.push({ nome: `Dados de Energia Psiônica (${tamanho})`, maximo: +numero, recupera: "longo" });
    if (c.especie === "Dragonborn") gerados.push({ nome: "Sopro Dracônico", maximo: prof, recupera: "longo" });
    if (c.especie === "Orc") gerados.push({ nome: "Ímpeto de Adrenalina", maximo: prof, recupera: "curto" });
    if (c.especie === "Dwarf") gerados.push({ nome: "Sentido Rochoso", maximo: prof, recupera: "longo" });
    if (c.especie === "Goliath") gerados.push({ nome: "Ancestralidade Gigante", maximo: prof, recupera: "longo" });
    if (c.especie === "Aasimar") gerados.push({ nome: "Mãos Curativas", maximo: 1, recupera: "longo" });
    if (temTalento(talentos, "Lucky")) gerados.push({ nome: "Pontos de Sorte", maximo: prof, recupera: "longo" });
    const nomesGerados = new Set(gerados.map((r) => r.nome));
    const antigos = f.recursos || [];
    f.recursos = [
      ...gerados.map((r) => {
        const velho = antigos.find((x) => x.nome === r.nome);
        return { ...r, atual: velho ? Math.min(velho.atual, r.maximo) : r.maximo };
      }),
      ...antigos.filter((r) => !nomesGerados.has(r.nome) && !(ficha.criacao_recursos || []).includes(r.nome)),
    ];
    f.criacao_recursos = [...nomesGerados];

    // Características do nível (uma vez cada; o mestre lê)
    const blocos = [];
    const com = (nome, origem, texto) => blocos.push({ nome, origem, texto: texto || "" });
    if (esp) for (const t of esp.tracos) com(t.nome, esp.nome_pt + (t.nome.match(/Lineage|Ancestry|Legacy/) && c.linhagem ? ` — ${c.linhagem}` : ""), t.texto);
    for (const t of talentos) com(t.nome, `talento (${t.origem})`, achar(dados.talentos, t.nome.split(" (")[0])?.texto);
    if (cls) for (const x of cls.caracteristicas) {
      if (x.nivel > n || /^(Ability Score Improvement|Epic Boon|.* Subclass)$/.test(x.nome)) continue;
      com(x.nome, `${cls.nome_pt} ${x.niveis.filter((l) => l <= n).join(", ")}`, x.texto);
    }
    if (sub) for (const x of sub.caracteristicas) if (x.nivel <= n) com(x.nome, `${sub.nome} ${x.niveis.filter((l) => l <= n).join(", ")}`, x.texto);
    for (const e of ct.escolhas_sub) if (c.sub_escolhas?.[e.id]) com(`${e.rotulo}: ${c.sub_escolhas[e.id]}`, ct.sub.nome, "");
    for (const nome of (c.manobras || []).slice(0, ct.manobras)) com(nome, "Manobra (Battle Master)", achar(dados.manobras, nome)?.texto);
    if (ct.sub?.nome === "Battle Master" && c.ferramenta_sub) com(`Student of War: ${c.ferramenta_sub}`, "Battle Master", "");
    for (const nome of c.invocacoes.slice(0, ct.invocacoes)) com(nome, "Invocação Mística", achar(dados.invocacoes, nome)?.texto);
    for (const nome of c.metamagias.slice(0, ct.metamagias)) com(nome, "Metamagia", achar(dados.metamagias, nome)?.texto);
    f.caracteristicas_lista = blocos;
    f.caracteristicas = blocos.map((b) => `${b.nome} (${b.origem})${b.texto ? ": " + b.texto : ""}`).join("\n\n");

    const valores = Object.entries(cls?.colunas || {}).filter(([k]) => !(k in (cls.recuperacao || {})) && !["Weapon Mastery", "Invocations"].includes(k))
      .map(([k, v]) => `${k}: ${v[n - 1]}`).filter((t) => !/: 0$/.test(t));
    f.valores_da_classe = valores;

    const ferramentas = [...(cls?.ferramentas || []), ...(ant?.ferramentas || [])];
    f.proficiencias_e_idiomas = [
      cls?.armaduras.length ? `Armaduras: ${cls.armaduras.join(", ")}` : "",
      cls ? `Armas: ${cls.armas.join(", ")}` : "",
      [...ferramentas, ...(ct.sub?.nome === "Battle Master" && c.ferramenta_sub ? [c.ferramenta_sub] : [])].length
        ? `Ferramentas: ${[...ferramentas, ...(ct.sub?.nome === "Battle Master" && c.ferramenta_sub ? [c.ferramenta_sub] : [])].join(", ")}` : "",
      `Idiomas: Comum e mais ${2 + (ant?.idiomas_extras || 0)} à sua escolha`,
      esp?.visao_no_escuro ? `Visão no escuro ${String(Math.round(esp.visao_no_escuro * 0.3))} m` : "",
      esp ? `Tamanho: ${esp.tamanho}` : "",
    ].filter(Boolean).join("\n");
    if (!String(f.inventario || "").trim()) {
      f.inventario = [...c.armas, c.armadura, c.escudo ? "Shield" : ""].filter(Boolean).join("\n");
    }
    return f;
  }

  return { ATR, ATR_EN, PADRAO, CUSTO, LINHAGENS, PERSONALIZADO, ESCOLHAS_DE_SUBCLASSE, antecedenteDe, padrao, achar,
    magiasDaSubclasse, opcoesDeMagiaExtra, subclasseDe, aleatoria, proficienteComArma, aplicar, contagens, atributos, bonusDoAntecedente, nivelMaxMagia, talentosEscolhidos };
})();

if (typeof module !== "undefined") module.exports = Criador;
