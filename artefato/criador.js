// Criador de personagem com as regras do SRD 5.2 (D&D 2024): escolha espécie,
// classe, subclasse, antecedente, perícias, equipamento e magias, e a ficha é
// preenchida com PV, salvaguardas, CA, ataques, espaços de magia, recursos e
// características do nível.
"use strict";

const Criador = (() => {
  const ATR = { for: "Força", des: "Destreza", con: "Constituição", int: "Inteligência", sab: "Sabedoria", car: "Carisma" };
  const mod = (v) => Math.floor((v - 10) / 2);
  const sinal = (n) => (n >= 0 ? "+" : "") + n;
  const RECURSOS_PT = { Rages: "Fúria", "Channel Divinity": "Canalizar Divindade", "Wild Shape": "Forma Selvagem",
    "Second Wind": "Retomar o Fôlego", "Focus Points": "Pontos de Foco", "Sorcery Points": "Pontos de Feitiçaria" };

  function padrao(f) {
    return {
      especie: "", classe: "", subclasse: "", antecedente: "",
      base: { ...(f?.atributos || { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 }) },
      bonus: { mais2: "", mais1: "" },
      pericias_classe: [], armadura: "", escudo: false, armas: [], magias: [],
    };
  }

  const achar = (lista, nome) => lista.find((x) => x.nome === nome);

  function nivelMaxMagia(cls, n) {
    if (!cls?.conjuracao) return 0;
    if (cls.pacto) return cls.pacto.nivel[n - 1] || 0;
    const linha = cls.espacos?.[n - 1] || [];
    let max = 0;
    linha.forEach((v, i) => { if (v > 0) max = i + 1; });
    return max;
  }

  function atributosFinais(c) {
    const a = {};
    for (const k of Object.keys(ATR)) a[k] = Math.min(20, (+c.base[k] || 10) + (c.bonus.mais2 === k ? 2 : 0) + (c.bonus.mais1 === k ? 1 : 0));
    return a;
  }

  // Monta a ficha a partir das escolhas. Campos que o jogador controla (nome,
  // PV atuais, moedas, notas, personalidade) ficam como estão.
  function aplicar(ficha, c, srd) {
    const cls = achar(srd.classes, c.classe);
    const esp = achar(srd.especies, c.especie);
    const ant = achar(srd.antecedentes, c.antecedente);
    const n = Math.max(1, Math.min(20, +ficha.nivel || 1));
    const f = structuredClone(ficha);
    f.criacao = structuredClone(c);
    f.atributos = atributosFinais(c);
    const m = (k) => mod(f.atributos[k]);
    const prof = 2 + Math.floor((n - 1) / 4);
    const sub = cls && n >= 3 ? achar(cls.subclasses, c.subclasse) : null;

    f.especie = esp ? esp.nome_pt : f.especie;
    f.classe = cls ? `${cls.nome_pt} (${cls.nome})` : f.classe;
    f.subclasse = sub ? sub.nome : "";
    f.antecedente = ant ? `${ant.nome_pt} (${ant.nome})` : f.antecedente;

    if (cls) {
      const d = cls.dado_de_vida;
      const pvAntes = f.pv_max;
      f.dado_de_vida = "d" + d;
      f.dados_de_vida_restantes = n;
      // Robustez Anã e Resiliência Dracônica somam 1 PV por nível.
      const extraPorNivel = (esp?.pv_extra_por_nivel || 0) + (cls.nome === "Sorcerer" && n >= 3 && c.subclasse === "Draconic Sorcery" ? 1 : 0);
      f.pv_max = Math.max(1, d + m("con") + (n - 1) * (d / 2 + 1 + m("con")) + extraPorNivel * n);
      if (f.pv_atual === pvAntes || f.pv_atual > f.pv_max) f.pv_atual = f.pv_max;
      f.salvaguardas_proficientes = [...cls.salvaguardas];
    }
    f.pericias_proficientes = [...new Set([...(ant?.pericias || []), ...c.pericias_classe])];
    f.pericias_especialista = (f.pericias_especialista || []).filter((p) => f.pericias_proficientes.includes(p));
    if (esp) f.deslocamento = `${(esp.deslocamento_pes / 5) * 1.5} m`.replace(".", ",");

    // Classe de Armadura
    const arm = achar(srd.armaduras, c.armadura);
    let ca;
    if (arm && arm.tipo !== "escudo") ca = arm.ca + (arm.tipo === "leve" ? m("des") : arm.tipo === "média" ? Math.min(2, m("des")) : 0);
    else if (cls?.nome === "Barbarian") ca = 10 + m("des") + m("con");
    else if (cls?.nome === "Monk" && !c.escudo) ca = 10 + m("des") + m("sab");
    else if (sub?.nome === "Draconic Sorcery") ca = 10 + m("des") + m("car");
    else ca = 10 + m("des");
    f.ca = ca + (c.escudo ? 2 : 0);

    // Ataques: as armas escolhidas, com o atributo e a proficiência certos.
    const proficiente = (w) => (cls?.armas || []).some((a) => a.toLowerCase().includes(w.categoria));
    f.ataques = c.armas.map((nome) => achar(srd.armas, nome)).filter(Boolean).map((w) => {
      const atributo = w.distancia ? "des" : w.propriedades.includes("acuidade") ? (m("des") > m("for") ? "des" : "for") : "for";
      return { nome: w.nome, atributo, proficiente: proficiente(w), bonus_extra: 0, dano: w.dano, soma_atributo_no_dano: true,
        tipo_dano: w.tipo_dano, notas: [w.propriedades.join(", "), w.maestria.length ? `maestria: ${w.maestria.join(", ")}` : ""].filter(Boolean).join("; ") };
    });

    // Conjuração
    if (cls?.conjuracao) {
      f.conjuracao.atributo = cls.conjuracao;
      const max = Array(9).fill(0);
      if (cls.pacto) { const nv = cls.pacto.nivel[n - 1]; if (nv) max[nv - 1] = cls.pacto.espacos[n - 1]; }
      else (cls.espacos?.[n - 1] || []).forEach((v, i) => (max[i] = v));
      f.conjuracao.espacos_max = max;
      f.conjuracao.espacos_usados = (f.conjuracao.espacos_usados || Array(9).fill(0)).map((u, i) => Math.min(u || 0, max[i]));
      const porNivel = {};
      const maxNv = nivelMaxMagia(cls, n);
      for (const nome of c.magias) {
        const s = achar(srd.magias, nome);
        if (s && cls.lista_de_magias.includes(s.nome) && s.nivel <= maxNv) (porNivel[s.nivel] ||= []).push(s.nome);
      }
      f.conjuracao.magias = Object.keys(porNivel).sort().map((k) => `${k === "0" ? "Truques" : `Nível ${k}`}: ${porNivel[k].join(", ")}`).join("\n");
    } else if (cls) {
      f.conjuracao = { atributo: null, espacos_max: Array(9).fill(0), espacos_usados: Array(9).fill(0), magias: "" };
    }

    // Recursos da classe (os que o jogador criou à mão continuam).
    if (cls) {
      const gerados = [];
      for (const [col, rec] of Object.entries(cls.recuperacao || {})) {
        const v = +cls.colunas[col]?.[n - 1] || 0;
        if (v > 0) gerados.push({ nome: RECURSOS_PT[col] || col, atual: v, maximo: v, recupera: rec });
      }
      if (cls.nome === "Bard") gerados.push({ nome: "Inspiração de Bardo", atual: Math.max(1, m("car")), maximo: Math.max(1, m("car")), recupera: n >= 5 ? "curto" : "longo" });
      if (cls.nome === "Sorcerer") gerados.push({ nome: "Feitiçaria Inata", atual: 2, maximo: 2, recupera: "longo" });
      if (cls.nome === "Wizard") gerados.push({ nome: "Recuperação Arcana", atual: 1, maximo: 1, recupera: "longo" });
      if (cls.nome === "Paladin") gerados.push({ nome: "Cura pelas Mãos (PV)", atual: 5 * n, maximo: 5 * n, recupera: "longo" });
      const nomes = new Set(gerados.map((r) => r.nome));
      const antigos = (f.recursos || []).filter((r) => !nomes.has(r.nome) && !(f.criacao_recursos || []).includes(r.nome));
      f.recursos = [...gerados.map((r) => {
        const velho = (f.recursos || []).find((x) => x.nome === r.nome);
        return velho ? { ...r, atual: Math.min(velho.atual, r.maximo) } : r;
      }), ...antigos];
      f.criacao_recursos = [...nomes];
    }

    // Características do nível (texto que o mestre lê).
    const blocos = [];
    if (esp) blocos.push(...esp.tracos.map((t) => `${t.nome} (${esp.nome_pt}): ${t.texto}`));
    if (ant?.talento) blocos.push(`Talento de origem — ${ant.talento}: ${ant.talento_texto}`);
    if (cls) {
      for (const x of cls.caracteristicas.filter((x) => x.nivel <= n && !/Subclass Feature|Ability Score Improvement$/.test(x.nome))) {
        blocos.push(`${x.nome} (${cls.nome_pt} ${x.nivel}): ${x.texto}`);
      }
      const asis = cls.caracteristicas.filter((x) => x.nivel <= n && x.nome === "Ability Score Improvement").length;
      if (asis) blocos.push(`Aumento de Atributo / Talento: ${asis} escolha(s) até o nível ${n} (some nos atributos base ou anote o talento).`);
    }
    if (sub) blocos.push(...sub.caracteristicas.filter((x) => x.nivel <= n).map((x) => `${x.nome} (${sub.nome} ${x.nivel}): ${x.texto}`));
    f.caracteristicas = blocos.join("\n\n");

    const extras = [
      cls?.armaduras.length ? `Armaduras: ${cls.armaduras.join(", ")}` : "",
      cls?.armas.length ? `Armas: ${cls.armas.join(", ")}` : "",
      [...(cls?.ferramentas || []), ...(ant?.ferramentas || [])].length ? `Ferramentas: ${[...(cls?.ferramentas || []), ...(ant?.ferramentas || [])].join(", ")}` : "",
      "Idiomas: Comum e mais dois à sua escolha",
      esp?.visao_no_escuro ? `Visão no escuro ${Math.round(esp.visao_no_escuro * 0.3)} m` : "",
    ].filter(Boolean);
    f.proficiencias_e_idiomas = extras.join("\n");
    if (!String(f.inventario || "").trim()) {
      f.inventario = [
        ...c.armas, c.armadura, c.escudo ? "Shield" : "",
        cls?.equipamento ? `Equipamento da classe — ${cls.equipamento}` : "",
        ant?.equipamento ? `Equipamento do antecedente — ${ant.equipamento.split("\n").filter((l) => /Equipment/.test(l)).join(" ")}` : "",
      ].filter(Boolean).join("\n");
    }
    return f;
  }

  // ---------- a interface do criador ----------
  function painel(ficha, srd, aoAplicar) {
    const c = { ...padrao(ficha), ...structuredClone(ficha?.criacao || {}) };
    const caixa = el("fieldset", { class: "criador" }, el("legend", {}, "Criar com as regras (SRD 5.2)"));
    const corpo = el("div");
    caixa.append(el("p", { class: "dica" }, "Escolha espécie, classe e antecedente; ajuste o nível na seção Personagem. \"Aplicar\" preenche PV, salvaguardas, perícias, CA, ataques, magias, recursos e características. Nomes de regras e magias ficam em inglês, como no SRD."), corpo);

    const opcoes = (lista, rotulo) => [el("option", { value: "" }, "(escolha)"), ...lista.map((x) => el("option", { value: x.nome }, rotulo(x)))];
    const sel = (id, lista, rotulo, chave) => {
      const s = el("select", { id }, ...opcoes(lista, rotulo));
      s.value = c[chave] || "";
      s.addEventListener("change", () => { c[chave] = s.value; desenhar(); });
      return s;
    };

    function nivelAtual() {
      const campo = caixa.closest("form")?.elements.nivel;
      return Math.max(1, Math.min(20, parseInt(campo?.value, 10) || ficha?.nivel || 1));
    }

    let blocoMagias = null;

    // Só a lista de magias depende do nível: ao mudar o nível, redesenha apenas ela
    // (redesenhar tudo tiraria o foco de quem está digitando nos atributos).
    function desenharMagias() {
      if (!blocoMagias) return;
      blocoMagias.replaceChildren();
      const cls = achar(srd.classes, c.classe);
      if (!cls?.conjuracao) return;
      const n = nivelAtual();
      const maxNv = nivelMaxMagia(cls, n);
      const lista = srd.magias.filter((s) => cls.lista_de_magias.includes(s.nome) && s.nivel <= maxNv);
      const qTruques = cls.truques?.[n - 1] || 0;
      const qPrep = cls.magias_preparadas?.[n - 1] || 0;
      const cont = el("p", { class: "dica" });
      const atualiza = () => {
        const t = c.magias.filter((nome) => achar(srd.magias, nome)?.nivel === 0).length;
        const p = c.magias.length - t;
        cont.textContent = `Truques ${t}/${qTruques} · magias preparadas ${p}/${qPrep} · até o ${maxNv}º círculo`;
        cont.style.color = t > qTruques || p > qPrep ? "var(--falha)" : "";
      };
      const grupos = {};
      for (const s of lista) (grupos[s.nivel] ||= []).push(s);
      blocoMagias.append(el("h4", {}, "Magias"), cont, ...Object.entries(grupos).map(([nv, ss]) => el("details", { open: nv === "0" || nv === "1" },
        el("summary", {}, nv === "0" ? "Truques" : `${nv}º círculo`),
        el("div", { class: "grade", style: "--cols:2" }, ...ss.map((s) => {
          const cx = el("input", { type: "checkbox", checked: c.magias.includes(s.nome) });
          cx.addEventListener("change", () => { c.magias = cx.checked ? [...c.magias, s.nome] : c.magias.filter((x) => x !== s.nome); atualiza(); });
          return el("label", { class: "check", title: `${s.escola} · ${s.tempo} · ${s.alcance} · ${s.componentes}${s.concentracao ? " · concentração" : ""}\n\n${s.texto.slice(0, 600)}` }, cx, s.nome);
        })))));
      atualiza();
    }

    function desenhar() {
      const cls = achar(srd.classes, c.classe);
      const ant = achar(srd.antecedentes, c.antecedente);
      corpo.replaceChildren();
      corpo.append(el("div", { class: "grade" },
        el("label", {}, "Espécie", sel("cr-especie", srd.especies, (x) => `${x.nome_pt} (${x.nome})`, "especie")),
        el("label", {}, "Classe", sel("cr-classe", srd.classes, (x) => `${x.nome_pt} (${x.nome})`, "classe")),
        el("label", {}, "Antecedente", sel("cr-antecedente", srd.antecedentes, (x) => `${x.nome_pt} (${x.nome})`, "antecedente")),
        cls ? el("label", {}, `${cls.titulo_subclasse} (nível 3+)`, sel("cr-subclasse", cls.subclasses, (x) => x.nome, "subclasse")) : el("span"),
      ));

      // Atributos base + bônus do antecedente
      const base = el("div", { class: "grade", style: "--cols:6" }, ...Object.entries(ATR).map(([k, nome]) => {
        const i = el("input", { type: "number", min: 3, max: 20, value: c.base[k], id: `cr-base-${k}`, "aria-label": `${nome} base` });
        i.addEventListener("input", () => { c.base[k] = parseInt(i.value, 10) || 10; resumoAtr(); });
        return el("label", {}, k.toUpperCase(), i);
      }));
      const resumo = el("p", { class: "dica" });
      const resumoAtr = () => {
        const a = atributosFinais(c);
        resumo.textContent = "Com o antecedente: " + Object.keys(ATR).map((k) => `${k.toUpperCase()} ${a[k]} (${sinal(mod(a[k]))})`).join(" · ");
      };
      corpo.append(el("p", { class: "dica" }, "Atributos base (antes do antecedente). Conjunto padrão: 15, 14, 13, 12, 10, 8."), base);
      if (ant) {
        const op = ant.atributos.map((a) => el("option", { value: a }, ATR[a]));
        const s2 = el("select", { id: "cr-mais2" }, el("option", { value: "" }, "—"), ...op.map((o) => o.cloneNode(true)));
        const s1 = el("select", { id: "cr-mais1" }, el("option", { value: "" }, "—"), ...op.map((o) => o.cloneNode(true)));
        s2.value = c.bonus.mais2; s1.value = c.bonus.mais1;
        s2.addEventListener("change", () => { c.bonus.mais2 = s2.value; resumoAtr(); });
        s1.addEventListener("change", () => { c.bonus.mais1 = s1.value; resumoAtr(); });
        corpo.append(el("div", { class: "grade" }, el("label", {}, "+2 em", s2), el("label", {}, "+1 em", s1)));
      }
      resumoAtr();
      corpo.append(resumo);

      // Perícias da classe
      if (cls) {
        const q = cls.pericias_escolha.quantidade;
        const fixas = ant?.pericias || [];
        const contador = el("span", { class: "dica" });
        const atualiza = () => {
          contador.textContent = `${c.pericias_classe.length}/${q}`;
          contador.style.color = c.pericias_classe.length > q ? "var(--falha)" : "";
        };
        c.pericias_classe = c.pericias_classe.filter((p) => cls.pericias_escolha.de.includes(p));
        corpo.append(el("p", {}, `Perícias da classe: escolha ${q} `, contador,
          fixas.length ? el("span", { class: "dica" }, ` · do antecedente: ${fixas.map((p) => Regras.PER[p]?.[1] || p).join(", ")}`) : null),
        el("div", { class: "grade", style: "--cols:2" }, ...cls.pericias_escolha.de.map((p) => {
          const cx = el("input", { type: "checkbox", checked: c.pericias_classe.includes(p) || fixas.includes(p), disabled: fixas.includes(p) });
          cx.addEventListener("change", () => {
            c.pericias_classe = cx.checked ? [...c.pericias_classe, p] : c.pericias_classe.filter((x) => x !== p);
            atualiza();
          });
          return el("label", { class: "check" }, cx, Regras.PER[p]?.[1] || p);
        })));
        atualiza();
      }

      // Equipamento
      const armaduras = srd.armaduras.filter((a) => a.tipo !== "escudo");
      const sa = el("select", { id: "cr-armadura" }, el("option", { value: "" }, "Sem armadura"), ...armaduras.map((a) => el("option", { value: a.nome }, `${a.nome} (${a.tipo}, CA ${a.ca})`)));
      sa.value = c.armadura;
      sa.addEventListener("change", () => (c.armadura = sa.value));
      const esc = el("input", { type: "checkbox", checked: c.escudo });
      esc.addEventListener("change", () => (c.escudo = esc.checked));
      corpo.append(el("div", { class: "grade" }, el("label", {}, "Armadura", sa), el("label", { class: "check", style: "align-self:end" }, esc, "Escudo (+2 CA)")));
      if (cls) corpo.append(el("p", { class: "dica" }, `Proficiências da classe — armaduras: ${cls.armaduras.join(", ") || "nenhuma"}; armas: ${cls.armas.join(", ")}`));
      const armas = el("details", {}, el("summary", {}, `Armas (${c.armas.length} escolhidas)`),
        el("div", { class: "grade", style: "--cols:2" }, ...srd.armas.map((w) => {
          const cx = el("input", { type: "checkbox", checked: c.armas.includes(w.nome) });
          cx.addEventListener("change", () => {
            c.armas = cx.checked ? [...c.armas, w.nome] : c.armas.filter((x) => x !== w.nome);
            armas.querySelector("summary").textContent = `Armas (${c.armas.length} escolhidas)`;
          });
          return el("label", { class: "check", title: `${w.dano} ${w.tipo_dano}; ${w.propriedades.join(", ")}` }, cx, `${w.nome} (${w.dano})`);
        })));
      corpo.append(armas);

      // Magias (escolhas fora da lista da classe ou acima do círculo são descartadas ao aplicar)
      blocoMagias = el("div");
      corpo.append(blocoMagias);
      desenharMagias();

      const botao = el("button", { type: "button" }, "Aplicar à ficha");
      botao.addEventListener("click", () => aoAplicar(c));
      corpo.append(el("p", { class: "dica" }, "Aplicar substitui PV máximos, salvaguardas, perícias, CA, ataques, magias, recursos da classe e características. Depois, clique em Salvar ficha."), botao);
    }

    queueMicrotask(desenhar);
    return { elemento: caixa, redesenhar: desenharMagias };
  }

  return { aplicar, painel, nivelMaxMagia, atributosFinais };
})();

if (typeof module !== "undefined") module.exports = Criador;
