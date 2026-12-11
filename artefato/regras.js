// Regras de D&D 5.5 (2024): dados, valores derivados da ficha, testes, ataques,
// dano, cura, morte, recursos e descansos. Mesma lógica de mesa/regras.py.
"use strict";

const Regras = (() => {
  const ATR = { for: "Força", des: "Destreza", con: "Constituição", int: "Inteligência", sab: "Sabedoria", car: "Carisma" };
  const PER = {
    acrobacia: ["des", "Acrobacia"], adestrar_animais: ["sab", "Adestrar Animais"], arcanismo: ["int", "Arcanismo"],
    atletismo: ["for", "Atletismo"], atuacao: ["car", "Atuação"], enganacao: ["car", "Enganação"],
    furtividade: ["des", "Furtividade"], historia: ["int", "História"], intimidacao: ["car", "Intimidação"],
    intuicao: ["sab", "Intuição"], investigacao: ["int", "Investigação"], medicina: ["sab", "Medicina"],
    natureza: ["int", "Natureza"], percepcao: ["sab", "Percepção"], persuasao: ["car", "Persuasão"],
    prestidigitacao: ["des", "Prestidigitação"], religiao: ["int", "Religião"], sobrevivencia: ["sab", "Sobrevivência"],
  };
  const CONDICOES = ["agarrado", "amedrontado", "atordoado", "caído", "cego", "contido", "enfeitiçado", "envenenado",
    "incapacitado", "inconsciente", "invisível", "paralisado", "petrificado", "surdo"];

  class ErroRegra extends Error {}

  const norm = (t) => String(t ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const ident = (t) => norm(t).replace(/_/g, "-").slice(0, 40) || "x";
  const mod = (v) => Math.floor((v - 10) / 2);
  const sinal = (n) => (n >= 0 ? "+" : "") + n;

  // ---------- dados ----------

  function d(lados) {
    const a = new Uint32Array(1);
    const limite = Math.floor(0x100000000 / lados) * lados;
    do crypto.getRandomValues(a); while (a[0] >= limite);
    return (a[0] % lados) + 1;
  }

  function rolar(expressao, critico = false) {
    const texto = String(expressao).replace(/\s+/g, "");
    if (!texto) throw new ErroRegra("expressão vazia");
    const re = /([+-])?(?:(\d*)d(\d+)|(\d+))/giy;
    const r = { expressao: String(expressao).trim(), dados: [], modificador: 0, total: 0 };
    let pos = 0, totalDados = 0;
    while (pos < texto.length) {
      re.lastIndex = pos;
      const m = re.exec(texto);
      if (!m || m.index !== pos || m[0] === "") throw new ErroRegra(`não entendi '${expressao}'`);
      if (pos > 0 && !m[1]) throw new ErroRegra(`falta + ou - em '${expressao}'`);
      const s = m[1] === "-" ? -1 : 1;
      if (m[3]) {
        const qtd = parseInt(m[2] || "1", 10) * (critico ? 2 : 1);
        const lados = parseInt(m[3], 10);
        totalDados += qtd;
        if (qtd < 1 || lados < 2 || lados > 1000 || totalDados > 100) throw new ErroRegra(`dados inválidos em '${expressao}'`);
        const v = Array.from({ length: qtd }, () => d(lados));
        r.dados.push([lados, v]);
        r.total += s * v.reduce((a, b) => a + b, 0);
      } else {
        r.modificador += s * parseInt(m[4], 10);
        r.total += s * parseInt(m[4], 10);
      }
      pos = re.lastIndex;
    }
    return r;
  }

  const detalhe = (r) => [...r.dados.map(([l, v]) => `${v.length}d${l}[${v.join(", ")}]`), r.modificador ? sinal(r.modificador) : null]
    .filter(Boolean).join(" ") || String(r.modificador);

  function d20(vantagem = "normal") {
    if (vantagem === "normal") { const v = d(20); return [v, [v]]; }
    const a = d(20), b = d(20);
    return [vantagem === "vantagem" ? Math.max(a, b) : Math.min(a, b), [a, b]];
  }

  // ---------- ficha (personagem) e criatura ----------

  const ehFicha = (e) => e && e.atributos !== undefined;
  const prof = (f) => 2 + Math.floor(((f.nivel || 1) - 1) / 4);
  const modF = (f, a) => mod(f.atributos[a] ?? 10);

  function atributoDe(nome) {
    const k = norm(nome).slice(0, 3);
    if (!ATR[k]) throw new ErroRegra(`atributo desconhecido: ${nome}`);
    return k;
  }

  function bonusPericia(e, pericia) {
    const k = norm(pericia);
    if (!PER[k]) throw new ErroRegra(`perícia desconhecida: ${pericia}`);
    const a = PER[k][0];
    if (!ehFicha(e)) return e.modificadores?.[a] ?? 0;
    let b = modF(e, a);
    if ((e.pericias_especialista || []).includes(k)) b += 2 * prof(e);
    else if ((e.pericias_proficientes || []).includes(k)) b += prof(e);
    return b;
  }

  function bonusSalvaguarda(e, a) {
    if (!ehFicha(e)) return e.salvaguardas?.[a] ?? e.modificadores?.[a] ?? 0;
    return modF(e, a) + ((e.salvaguardas_proficientes || []).includes(a) ? prof(e) : 0);
  }

  const bonusAtributo = (e, a) => (ehFicha(e) ? modF(e, a) : e.modificadores?.[a] ?? 0);

  function bonusTeste(e, tipo, nome) {
    let b = tipo === "pericia" ? bonusPericia(e, nome)
      : tipo === "salvaguarda" ? bonusSalvaguarda(e, atributoDe(nome))
      : bonusAtributo(e, atributoDe(nome));
    if (ehFicha(e)) b -= 2 * (e.exaustao || 0); // 2024: -2 por nível de exaustão
    return b;
  }

  function nomeTeste(tipo, nome) {
    if (tipo === "pericia") {
      const k = norm(nome);
      if (!PER[k]) throw new ErroRegra(`perícia desconhecida: ${nome}`);
      return PER[k][1];
    }
    const a = ATR[atributoDe(nome)];
    return tipo === "salvaguarda" ? `Salvaguarda de ${a}` : `Teste de ${a}`;
  }

  const bonusAtaque = (f, a) => modF(f, a.atributo) + (a.proficiente ? prof(f) : 0) + (a.bonus_extra || 0);
  const danoAtaque = (f, a) => (a.soma_atributo_no_dano && modF(f, a.atributo) ? `${a.dano}${sinal(modF(f, a.atributo))}` : a.dano);
  const iniciativa = (e) => (ehFicha(e) ? modF(e, "des") + (e.bonus_iniciativa_extra || 0) : e.bonus_iniciativa || 0);
  const cdMagia = (f) => (f.conjuracao?.atributo ? 8 + prof(f) + modF(f, f.conjuracao.atributo) : null);

  function resumo(f) {
    const p = [`PV ${f.pv_atual}/${f.pv_max}${f.pv_temp ? ` (+${f.pv_temp} temp)` : ""}`, `CA ${f.ca}`];
    const c = f.conjuracao || {};
    const esp = (c.espacos_max || []).map((m, i) => (m ? `${i + 1}º:${m - (c.espacos_usados?.[i] || 0)}/${m}` : null)).filter(Boolean);
    if (esp.length) p.push("espaços " + esp.join(" "));
    if (f.recursos?.length) p.push("recursos " + f.recursos.map((r) => `${r.nome} ${r.atual}/${r.maximo}`).join(", "));
    if (f.condicoes?.length) p.push("condições: " + f.condicoes.join(", "));
    if (f.exaustao) p.push(`exaustão ${f.exaustao}`);
    if (f.pv_atual === 0) p.push(`morrendo (sucessos ${f.salvaguardas_morte?.sucessos || 0}, falhas ${f.salvaguardas_morte?.falhas || 0})`);
    return p.join("; ");
  }

  function descricao(f, completa = false) {
    const atr = Object.entries(ATR).map(([a, n]) => `${n} ${f.atributos[a]} (${sinal(modF(f, a))})`).join(", ");
    const per = Object.entries(PER).filter(([k]) => f.pericias_proficientes?.includes(k) || f.pericias_especialista?.includes(k))
      .map(([k, [, n]]) => `${n} ${sinal(bonusPericia(f, k))}`).join(", ");
    const salv = Object.entries(ATR).map(([a, n]) => `${n} ${sinal(bonusSalvaguarda(f, a))}`).join(", ");
    const atq = (f.ataques || []).map((a) => `${a.nome} ${sinal(bonusAtaque(f, a))}, ${danoAtaque(f, a)} ${a.tipo_dano || ""}`.trim()).join("; ");
    const linhas = [
      `${f.nome} — ${f.especie || ""} ${f.classe || ""} ${f.subclasse || ""} (nível ${f.nivel}), antecedente ${f.antecedente || "—"}`,
      `Atributos: ${atr}. Proficiência +${prof(f)}.`,
      `Estado: ${resumo(f)}. Deslocamento ${f.deslocamento}. Iniciativa ${sinal(iniciativa(f))}. Percepção passiva ${10 + bonusPericia(f, "percepcao")}.`,
      `Salvaguardas: ${salv}.`, `Perícias treinadas: ${per || "nenhuma"}.`, `Ataques: ${atq || "nenhum"}.`,
    ];
    if (cdMagia(f) != null) linhas.push(`Conjuração (${ATR[f.conjuracao.atributo]}): CD ${cdMagia(f)}, ataque ${sinal(prof(f) + modF(f, f.conjuracao.atributo))}. Magias: ${f.conjuracao.magias || "—"}`);
    const caracteristicas = completa ? f.caracteristicas
      : (f.caracteristicas || "").split(/\n\n+/).map((b) => b.split(":")[0].trim()).filter(Boolean).join("; ") +
        ((f.caracteristicas || "").length ? " (texto completo: consultar_ficha)" : "");
    for (const [t, v] of [["Características", caracteristicas], ["Proficiências e idiomas", f.proficiencias_e_idiomas], ["Inventário", f.inventario], ["Personalidade", f.aparencia_e_personalidade]]) {
      if (v) linhas.push(`${t}: ${v}`);
    }
    const moedas = Object.entries(f.moedas || {}).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(", ");
    if (moedas) linhas.push(`Moedas: ${moedas}`);
    return linhas.join("\n");
  }

  function estadoVisivel(c) {
    if (c.pv_atual <= 0) return "derrotado";
    const f = c.pv_atual / c.pv_max;
    return f >= 1 ? "ileso" : f > 0.5 ? "ferido" : "gravemente ferido";
  }

  // ---------- ações ----------

  function teste(e, tipo, nome, cd, vantagem = "normal") {
    const descr = nomeTeste(tipo, nome);
    const bonus = bonusTeste(e, tipo, nome);
    const [natural, dados] = d20(vantagem);
    const total = natural + bonus;
    return { descricao: descr, dados, natural, bonus, total, cd, sucesso: cd == null ? null : total >= cd };
  }

  function acharAtaque(e, nome) {
    const k = norm(nome);
    const lista = e.ataques || [];
    const a = lista.find((x) => norm(x.nome) === k) || lista.find((x) => norm(x.nome).includes(k));
    if (!a) throw new ErroRegra(`ataque '${nome}' não está na ficha. Opções: ${lista.map((x) => x.nome).join(", ") || "nenhum"}`);
    return a;
  }

  function aplicarDano(alvo, valor, critico = false) {
    if (valor <= 0) return "sem dano";
    if (!ehFicha(alvo)) {
      alvo.pv_atual = Math.max(0, alvo.pv_atual - valor);
      return alvo.pv_atual === 0 ? "derrotado" : "";
    }
    let resto = valor;
    if (alvo.pv_temp) { const abs = Math.min(alvo.pv_temp, resto); alvo.pv_temp -= abs; resto -= abs; }
    if (!resto) return "absorvido pelos PV temporários";
    const m = (alvo.salvaguardas_morte ||= { sucessos: 0, falhas: 0 });
    if (alvo.pv_atual === 0) {
      if (resto >= alvo.pv_max) { m.falhas = 3; return "morto"; }
      m.falhas = Math.min(3, m.falhas + (critico ? 2 : 1));
      return m.falhas >= 3 ? "morto" : `falha contra a morte (${m.falhas}/3)`;
    }
    const excedente = resto - alvo.pv_atual;
    alvo.pv_atual = Math.max(0, alvo.pv_atual - resto);
    if (alvo.pv_atual > 0) return "";
    if (excedente >= alvo.pv_max) { m.falhas = 3; return "morto (dano massivo)"; }
    alvo.condicoes ||= [];
    if (!alvo.condicoes.includes("inconsciente")) alvo.condicoes.push("inconsciente");
    m.sucessos = 0; m.falhas = 0;
    return "caiu inconsciente";
  }

  function curar(alvo, valor) {
    if (valor <= 0) return "";
    const caido = alvo.pv_atual === 0;
    alvo.pv_atual = Math.min(alvo.pv_max, alvo.pv_atual + valor);
    if (ehFicha(alvo) && caido) {
      alvo.salvaguardas_morte = { sucessos: 0, falhas: 0 };
      alvo.condicoes = (alvo.condicoes || []).filter((c) => c !== "inconsciente");
      return "recobrou a consciência";
    }
    return "";
  }

  function atacar(atacante, alvo, nomeAtaque, vantagem = "normal") {
    const a = acharAtaque(atacante, nomeAtaque);
    const bonus = ehFicha(atacante) ? bonusAtaque(atacante, a) - 2 * (atacante.exaustao || 0) : a.bonus;
    const expr = ehFicha(atacante) ? danoAtaque(atacante, a) : a.dano;
    const [natural, dados] = d20(vantagem);
    const total = natural + bonus;
    const critico = natural === 20;
    const acertou = critico || (natural !== 1 && total >= alvo.ca);
    const r = { ataque: a.nome, dados, natural, bonus, total, ca_alvo: alvo.ca, acertou, critico, dano: null, detalhe_dano: null, efeito: "" };
    if (acertou) {
      const rol = rolar(expr, critico);
      r.dano = Math.max(0, rol.total);
      r.detalhe_dano = detalhe(rol);
      r.efeito = aplicarDano(alvo, r.dano, critico);
    }
    return r;
  }

  function salvaguardaMorte(f) {
    if (f.pv_atual > 0) throw new ErroRegra(`${f.nome} não está com 0 PV`);
    const n = d(20);
    const m = (f.salvaguardas_morte ||= { sucessos: 0, falhas: 0 });
    let efeito;
    if (n === 20) { curar(f, 1); efeito = "20 natural: recupera 1 PV e acorda"; }
    else if (n === 1) { m.falhas = Math.min(3, m.falhas + 2); efeito = "1 natural: duas falhas"; }
    else if (n >= 10) { m.sucessos = Math.min(3, m.sucessos + 1); efeito = "sucesso"; }
    else { m.falhas = Math.min(3, m.falhas + 1); efeito = "falha"; }
    if (m.falhas >= 3) efeito += "; morreu";
    else if (m.sucessos >= 3) efeito += "; estável";
    return { natural: n, efeito, sucessos: m.sucessos, falhas: m.falhas };
  }

  function usarRecurso(f, recurso, qtd = 1) {
    const k = norm(recurso);
    if (k.startsWith("espaco")) {
      const n = parseInt(k.replace(/\D/g, ""), 10);
      if (!(n >= 1 && n <= 9)) throw new ErroRegra("use espaco_1 a espaco_9");
      const c = f.conjuracao;
      const livres = (c.espacos_max[n - 1] || 0) - (c.espacos_usados[n - 1] || 0);
      if (livres < qtd) throw new ErroRegra(`${f.nome} não tem espaço de ${n}º nível livre (${livres}/${c.espacos_max[n - 1] || 0})`);
      c.espacos_usados[n - 1] = (c.espacos_usados[n - 1] || 0) + qtd;
      return `espaço de ${n}º nível: restam ${livres - qtd}`;
    }
    const r = (f.recursos || []).find((x) => norm(x.nome) === k);
    if (!r) throw new ErroRegra(`recurso '${recurso}' não está na ficha. Recursos: ${(f.recursos || []).map((x) => x.nome).join(", ") || "nenhum"}`);
    if (r.atual < qtd) throw new ErroRegra(`${f.nome} não tem ${r.nome} disponível (${r.atual})`);
    r.atual -= qtd;
    return `${r.nome}: restam ${r.atual}/${r.maximo}`;
  }

  function descansar(f, tipo, dadosVida = 0) {
    const efeitos = [];
    if (tipo === "curto") {
      const gastar = Math.min(dadosVida, f.dados_de_vida_restantes || 0);
      if (gastar && f.pv_atual < f.pv_max) {
        let expr = `${gastar}${f.dado_de_vida || "d8"}`;
        if (modF(f, "con")) expr += sinal(modF(f, "con") * gastar);
        const rol = rolar(expr);
        f.dados_de_vida_restantes -= gastar;
        curar(f, Math.max(gastar, rol.total));
        efeitos.push(`gastou ${gastar} dado(s) de vida: +${rol.total} PV`);
      }
      for (const r of f.recursos || []) if (r.recupera === "curto") r.atual = r.maximo;
      efeitos.push("recursos de descanso curto recuperados");
      return efeitos;
    }
    f.pv_atual = f.pv_max; f.pv_temp = 0; f.dados_de_vida_restantes = f.nivel;
    f.conjuracao.espacos_usados = Array(9).fill(0);
    for (const r of f.recursos || []) if (r.recupera !== "nenhum") r.atual = r.maximo;
    f.salvaguardas_morte = { sucessos: 0, falhas: 0 };
    f.condicoes = (f.condicoes || []).filter((c) => c !== "inconsciente");
    if (f.exaustao) f.exaustao -= 1;
    efeitos.push("PV, dados de vida, espaços de magia e recursos recuperados");
    return efeitos;
  }

  return { ATR, PER, CONDICOES, ErroRegra, norm, ident, mod, sinal, d, rolar, detalhe, d20, ehFicha, prof, bonusTeste, nomeTeste,
    bonusAtaque, danoAtaque, iniciativa, bonusAtributo, resumo, descricao, estadoVisivel, teste, acharAtaque, aplicarDano,
    curar, atacar, salvaguardaMorte, usarRecurso, descansar };
})();
