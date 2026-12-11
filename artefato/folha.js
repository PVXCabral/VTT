// A aba Ficha: montar o personagem pelas regras de 2024, acompanhar o que muda
// em jogo e ver a folha calculada. Cada informação aparece num lugar só.
"use strict";

const EditorFicha = (() => {
  const C = Criador;
  const R = Regras;
  const sinal = (n) => (n >= 0 ? "+" : "") + n;
  const mod = (v) => Math.floor((v - 10) / 2);
  const opt = (valor, texto, sel) => el("option", { value: valor, selected: valor === sel }, texto);
  const nomeAtr = (a) => `${C.ATR[a]} (${C.ATR_EN[a]})`;
  const CONDICOES = ["agarrado", "amedrontado", "atordoado", "caído", "cego", "contido", "enfeitiçado", "envenenado",
    "incapacitado", "inconsciente", "invisível", "paralisado", "petrificado", "surdo"];

  function render(alvo, ficha, opcoes) {
    const dados = opcoes.dados;
    let f = structuredClone(ficha || fichaVazia(opcoes.nomePadrao || ""));
    if (!f.modo) f.modo = ficha && !ficha.criacao && ficha.classe ? "manual" : "regras";
    let c = C.padrao(f);
    const editavel = !!opcoes.editavel;
    const marcarEdicao = () => opcoes.aoEditar?.();

    alvo.replaceChildren();
    if (!dados) {
      alvo.append(el("p", { class: "dica" }, "Carregando as regras…"));
      return;
    }

    // ---------- topo: nome, nível e modo ----------
    const nome = el("input", { id: "f-nome", value: f.nome || "", maxlength: 60, placeholder: "Nome do personagem", disabled: !editavel });
    const nivel = el("input", { id: "f-nivel", type: "number", min: 1, max: 20, value: f.nivel || 1, disabled: !editavel });
    const modoRegras = el("button", { type: "button", class: f.modo === "regras" ? "" : "secundario", disabled: !editavel }, "Pelas regras");
    const modoManual = el("button", { type: "button", class: f.modo === "manual" ? "" : "secundario", disabled: !editavel }, "Manual");
    const modos = el("div", { class: "modos", role: "group", "aria-label": "Modo da ficha" }, modoRegras, modoManual);
    // No modo manual, nome e nível ficam no próprio editor manual.
    const topo = f.modo === "manual" ? el("div", { class: "ficha-topo" }, modos)
      : el("div", { class: "ficha-topo" }, el("label", { for: "f-nome" }, "Nome", nome), el("label", { for: "f-nivel" }, "Nível", nivel), modos);
    const corpo = el("div");
    const barra = el("div", { class: "barra-ficha" });
    alvo.append(topo, corpo, barra);

    modoRegras.addEventListener("click", () => { f.modo = "regras"; recalcular(); render(alvo, f, opcoes); marcarEdicao(); });
    modoManual.addEventListener("click", () => { f.modo = "manual"; render(alvo, f, opcoes); marcarEdicao(); });
    nome.addEventListener("input", () => { f.nome = nome.value; nome.dataset.sorteado = ""; marcarEdicao(); desenharFolha(); });
    let espera;
    nivel.addEventListener("input", () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        const n = Math.max(1, Math.min(20, parseInt(nivel.value, 10) || 1));
        if (n === f.nivel) return;
        f.nivel = n;
        recalcular();
        desenharEscolhas();
        desenharEmJogo();
        desenharFolha();
        marcarEdicao();
      }, 500);
    });

    if (f.modo === "manual") {
      EditorManual.render(corpo, f, { ...opcoes, aoSalvar: (dados2) => opcoes.aoSalvar({ ...dados2, modo: "manual" }) });
      return;
    }

    // ---------- seções ----------
    const secEscolhas = el("details", { class: "secao", open: !c.classe }, el("summary", {}, "Montar pelas regras"));
    const escolhas = el("div");
    secEscolhas.append(escolhas);
    const secJogo = el("details", { class: "secao", open: !!c.classe }, el("summary", {}, "Em jogo"));
    const emJogo = el("div");
    secJogo.append(emJogo);
    const secFolha = el("details", { class: "secao", open: !!c.classe }, el("summary", {}, "Folha"));
    const folha = el("div");
    secFolha.append(folha);
    corpo.append(secEscolhas, secJogo, secFolha);

    function recalcular() {
      if (f.modo === "regras" && (c.classe || c.especie || c.antecedente)) f = C.aplicar(f, c, dados);
    }

    // Mudança numa escolha: recalcula e redesenha. O foco volta ao controle de mesmo id.
    function mudou(redesenharEscolhas = true) {
      recalcular();
      const foco = document.activeElement?.id;
      const rolagem = alvo.closest(".painel")?.scrollTop;
      if (redesenharEscolhas) desenharEscolhas();
      desenharEmJogo();
      desenharFolha();
      if (foco) document.getElementById(foco)?.focus({ preventScroll: true });
      if (rolagem != null) alvo.closest(".painel").scrollTop = rolagem;
      marcarEdicao();
    }

    // ---------- montar pelas regras ----------
    function selecao(id, rotulo, itens, valor, aoMudar, vazio = "(escolha)") {
      const s = el("select", { id, disabled: !editavel }, opt("", vazio, valor), ...itens.map(([v, t]) => opt(v, t, valor)));
      s.addEventListener("change", () => aoMudar(s.value));
      return el("label", { for: id }, rotulo, s);
    }

    function caixas(id, itens, marcados, limite, aoMudar, colunas = 2) {
      const grade = el("div", { class: "grade", style: `--cols:${colunas}` });
      const cheio = limite != null && marcados.length >= limite;
      itens.forEach(([v, t, dica], i) => {
        const marcado = marcados.includes(v);
        const cx = el("input", { type: "checkbox", id: `${id}-${i}`, checked: marcado, disabled: !editavel || (cheio && !marcado) });
        cx.addEventListener("change", () => aoMudar(cx.checked ? [...marcados, v] : marcados.filter((x) => x !== v)));
        grade.append(el("label", { class: "check", for: `${id}-${i}`, title: dica || "" }, cx, t));
      });
      return grade;
    }

    function limparSubclasse() {
      Object.assign(c, { manobras: [], sub_escolhas: {}, magias_extra: [], pericias_sub: [], ferramenta_sub: "", estilo_de_luta_2: "" });
    }

    const contador = (atual, max) => el("span", { class: atual > max ? "nok" : atual === max ? "ok" : "dica" }, ` ${atual}/${max}`);
    const perNome = (p) => R.PER[p]?.[1] || p;

    function desenharEscolhas() {
      escolhas.replaceChildren();
      const n = f.nivel || 1;
      const cls = C.achar(dados.classes, c.classe);
      const esp = C.achar(dados.especies, c.especie);
      const ant = C.antecedenteDe(c, dados);
      const ct = C.contagens(cls, n, dados, c);
      const bloco = (titulo, ...filhos) => escolhas.append(el("div", { class: "bloco" }, el("h4", {}, titulo), ...filhos));

      // Personagem aleatório: só a classe é escolhida; o resto segue as regras.
      if (editavel) {
        const classeSorteio = el("select", { id: "c-aleatoria-classe" }, opt("", "Qualquer classe", ""),
          ...dados.classes.map((x) => opt(x.nome, `${x.nome_pt} (${x.nome})`, c.classe)));
        const gerar = el("button", { type: "button", id: "c-aleatoria" }, "Gerar");
        gerar.addEventListener("click", () => {
          const classe = classeSorteio.value || dados.classes[Math.floor(Math.random() * dados.classes.length)].nome;
          const { escolhas: novas, nome: nomeSorteado } = C.aleatoria(classe, f.nivel || 1, dados);
          c = novas;
          // Personagem novo: recomeça PV, recursos, espaços e inventário.
          Object.assign(f, { inventario: "", recursos: [], criacao_recursos: [], nivel_aplicado: 0, pv_max: 0, pv_atual: 0,
            conjuracao: { atributo: null, espacos_max: Array(9).fill(0), espacos_usados: Array(9).fill(0), magias: "" } });
          if (!nome.value.trim() || nome.dataset.sorteado === "1") {
            nome.value = nomeSorteado;
            nome.dataset.sorteado = "1";
            f.nome = nomeSorteado;
          }
          mudou();
          opcoes.aoAviso?.(`Personagem gerado: ${dados.classes.find((x) => x.nome === classe).nome_pt} nível ${f.nivel || 1}. Revise e salve.`);
        });
        escolhas.append(el("div", { class: "bloco aleatorio" }, el("h4", {}, "Personagem aleatório"),
          el("p", { class: "dica" }, "Escolha a classe e clique em Gerar: espécie, antecedente, atributos, subclasse, perícias, equipamento e magias são sorteados dentro das regras, no nível acima. Depois ajuste o que quiser e salve."),
          el("div", { class: "linha-aleatoria" }, el("label", { for: "c-aleatoria-classe" }, "Classe", classeSorteio), gerar)));
      }

      // Origem
      const origem = [
        selecao("c-especie", "Espécie", dados.especies.map((e) => [e.nome, `${e.nome_pt}${e.nome_pt !== e.nome ? ` (${e.nome})` : ""}${e.fonte === "DSotDQ" ? " · Dragonlance" : ""}`]),
          c.especie, (v) => { c.especie = v; c.linhagem = ""; c.pericias_especie = []; c.talento_extra = ""; mudou(); }),
        selecao("c-antecedente", "Antecedente", [
          ...dados.antecedentes.map((b) => [b.nome, `${b.nome_pt}${b.nome_pt !== b.nome ? ` (${b.nome})` : ""}${b.fonte === "DSotDQ" ? " · Dragonlance" : ""}`]),
          [C.PERSONALIZADO, "Personalizado (Custom Background)"]],
          c.antecedente, (v) => { c.antecedente = v; c.bonus = { tipo: "2+1", mais2: "", mais1: "", tres: [] }; mudou(); }),
        selecao("c-classe", "Classe", dados.classes.map((x) => [x.nome, `${x.nome_pt} (${x.nome})`]),
          c.classe, (v) => { c.classe = v; c.subclasse = ""; c.pericias_classe = []; c.especialidades = []; c.magias = []; c.maestrias = []; c.invocacoes = []; c.metamagias = []; c.estilo_de_luta = ""; limparSubclasse(); mudou(); }),
      ];
      if (cls) {
        const sub = selecao("c-subclasse", `${cls.titulo_subclasse}${n < 3 ? " (a partir do nível 3)" : ""}`,
          cls.subclasses.map((s) => [s.nome, `${s.nome}${s.fonte === "DSotDQ" ? " · Dragonlance" : ""}`]), c.subclasse, (v) => {
            c.subclasse = v; limparSubclasse();
            if (!cls.conjuracao) c.magias = []; // as magias do Cavaleiro Místico/Trapaceiro Arcano são da subclasse
            mudou();
          });
        if (n < 3) sub.querySelector("select").disabled = true;
        origem.push(sub);
      }
      const linhagem = C.LINHAGENS[c.especie];
      if (linhagem) origem.push(selecao("c-linhagem", linhagem.rotulo, Object.entries(linhagem.opcoes).map(([k, dano]) => [k, dano ? `${k} (${dano})` : k]), c.linhagem, (v) => { c.linhagem = v; mudou(); }));
      bloco("Origem e classe", el("div", { class: "grade" }, ...origem));

      if (esp?.pericias_escolha?.quantidade) {
        const q = esp.pericias_escolha.quantidade;
        bloco(`Perícia da espécie`, el("p", { class: "dica" }, `Escolha ${q}`, contador(c.pericias_especie.length, q)),
          caixas("c-per-esp", esp.pericias_escolha.de.map((p) => [p, perNome(p)]), c.pericias_especie, q, (v) => { c.pericias_especie = v; mudou(); }, 3));
      }
      if (c.especie === "Human") {
        bloco("Talento de origem extra (Humano: Versátil)", selecao("c-talento-extra", "Talento",
          dados.talentos.filter((t) => t.categoria === "Origem").map((t) => [t.nome, t.nome]), c.talento_extra, (v) => { c.talento_extra = v; mudou(); }));
      }

      if (ant?.personalizado) {
        const p = (c.personalizado ||= { nome: "", atributos: [], pericias: [], ferramenta: "", talento: "" });
        const nomeAnt = el("input", { id: "c-pers-nome", value: p.nome, maxlength: 60, placeholder: "Ex.: Refugiado de Solace", disabled: !editavel });
        nomeAnt.addEventListener("input", () => { p.nome = nomeAnt.value; recalcular(); desenharFolha(); marcarEdicao(); });
        const ferramenta = el("input", { id: "c-pers-ferr", value: p.ferramenta, maxlength: 60, list: "lista-ferramentas", placeholder: "Ex.: Thieves' Tools", disabled: !editavel });
        ferramenta.addEventListener("input", () => { p.ferramenta = ferramenta.value; recalcular(); desenharFolha(); marcarEdicao(); });
        const ferramentas = ["Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies", "Carpenter's Tools", "Cartographer's Tools",
          "Cobbler's Tools", "Cook's Utensils", "Disguise Kit", "Forgery Kit", "Gaming Set", "Glassblower's Tools", "Herbalism Kit",
          "Jeweler's Tools", "Leatherworker's Tools", "Mason's Tools", "Musical Instrument", "Navigator's Tools", "Painter's Supplies",
          "Poisoner's Kit", "Potter's Tools", "Smith's Tools", "Thieves' Tools", "Tinker's Tools", "Weaver's Tools", "Woodcarver's Tools"];
        bloco("Antecedente personalizado",
          el("p", { class: "dica" }, "Regra de 2024: escolha três atributos, um talento de origem, duas perícias e uma ferramenta. Equipamento: 50 PO em itens (ou 50 PO)."),
          el("label", { for: "c-pers-nome" }, "Nome do antecedente", nomeAnt),
          el("p", {}, "Três atributos", contador(p.atributos.length, 3)),
          caixas("c-pers-atr", Object.keys(C.ATR).map((a) => [a, nomeAtr(a)]), p.atributos, 3, (v) => {
            p.atributos = v;
            c.bonus = { ...c.bonus, mais2: v.includes(c.bonus.mais2) ? c.bonus.mais2 : "", mais1: v.includes(c.bonus.mais1) ? c.bonus.mais1 : "", tres: (c.bonus.tres || []).filter((a) => v.includes(a)) };
            mudou();
          }, 3),
          selecao("c-pers-talento", "Talento de origem", dados.talentos.filter((t) => t.categoria === "Origem").map((t) => [t.nome, t.nome]), p.talento, (v) => { p.talento = v; mudou(); }),
          el("p", {}, "Duas perícias", contador(p.pericias.length, 2)),
          caixas("c-pers-per", Object.entries(R.PER).map(([k, [, nomeP]]) => [k, nomeP]), p.pericias, 2, (v) => { p.pericias = v; mudou(); }, 3),
          el("label", { for: "c-pers-ferr" }, "Ferramenta", ferramenta),
          el("datalist", { id: "lista-ferramentas" }, ...ferramentas.map((t) => el("option", { value: t }))));
      }
      if (ant && ant.atributos.length) {
        const op = ant.atributos.map((a) => [a, nomeAtr(a)]);
        const tipo = el("div", { class: "modos" },
          ...[["2+1", "+2 e +1"], ["1+1+1", "+1 em três"]].map(([v, t]) => {
            const b = el("button", { type: "button", class: c.bonus.tipo === v ? "" : "secundario", disabled: !editavel }, t);
            b.addEventListener("click", () => { c.bonus = { tipo: v, mais2: "", mais1: "", tres: [] }; mudou(); });
            return b;
          }));
        const linhas = c.bonus.tipo === "1+1+1"
          ? [caixas("c-tres", op, c.bonus.tres, 3, (v) => { c.bonus.tres = v; mudou(); }, 3)]
          : [el("div", { class: "grade" },
            selecao("c-mais2", "+2 em", op, c.bonus.mais2, (v) => { c.bonus.mais2 = v; if (c.bonus.mais1 === v) c.bonus.mais1 = ""; mudou(); }, "—"),
            selecao("c-mais1", "+1 em", op.filter(([a]) => a !== c.bonus.mais2), c.bonus.mais1, (v) => { c.bonus.mais1 = v; mudou(); }, "—"))];
        bloco(ant.personalizado ? "Bônus de atributo do antecedente" : `Antecedente: ${ant.nome_pt}`,
          ant.personalizado ? null : el("p", { class: "dica" }, `Perícias: ${ant.pericias.map(perNome).join(", ")} · Talento: ${ant.talento}${ant.ferramentas.length ? ` · Ferramenta: ${ant.ferramentas.join(", ")}` : ""}`),
          tipo, ...linhas);
      }

      // Atributos
      const metodo = el("div", { class: "modos" }, ...[["padrao", "Conjunto padrão"], ["compra", "Compra de pontos"], ["livre", "Livre (dados)"]].map(([v, t]) => {
        const b = el("button", { type: "button", class: c.metodo === v ? "" : "secundario", disabled: !editavel }, t);
        b.addEventListener("click", () => {
          c.metodo = v;
          if (v === "padrao") {
            // Distribui 15,14,13,12,10,8 começando pelos atributos principais da classe.
            const ordem = [...new Set([...(cls?.atributo_principal || []), "con", "des", "sab", "for", "int", "car"])];
            ordem.forEach((a, i) => (c.base[a] = C.PADRAO[i]));
          } else if (v === "compra") for (const a of Object.keys(C.ATR)) c.base[a] = Math.min(15, Math.max(8, c.base[a]));
          mudou();
        });
        return b;
      }));
      const ant2 = C.bonusDoAntecedente(c, ant?.personalizado ? ant.atributos : null);
      const finais = C.atributos(c, n, cls);
      const custo = Object.values(c.base).reduce((s, v) => s + (C.CUSTO[v] ?? 99), 0);
      const tabela = el("div", { class: "atr-tabela" },
        el("span", { class: "dica" }, ""), el("span", { class: "dica" }, "Base"), el("span", { class: "dica" }, "Total"), el("span", { class: "dica" }, "Mod"),
        ...Object.keys(C.ATR).flatMap((a) => {
          let campo;
          if (c.metodo === "livre") {
            campo = el("input", { type: "number", min: 3, max: 18, id: `c-base-${a}`, value: c.base[a], disabled: !editavel, "aria-label": `${C.ATR[a]} base` });
            campo.addEventListener("input", () => { c.base[a] = Math.max(3, Math.min(18, parseInt(campo.value, 10) || 8)); recalcular(); desenharEmJogo(); desenharFolha(); atualizarTotais(); marcarEdicao(); });
          } else {
            const valores = c.metodo === "padrao" ? C.PADRAO : [8, 9, 10, 11, 12, 13, 14, 15];
            campo = el("select", { id: `c-base-${a}`, disabled: !editavel, "aria-label": `${C.ATR[a]} base` }, ...valores.map((v) => opt(String(v), String(v), String(c.base[a]))));
            campo.addEventListener("change", () => { c.base[a] = +campo.value; mudou(); });
          }
          const extra = ant2[a] ? ` (+${ant2[a]})` : "";
          return [el("span", { class: "nome-atr" }, `${C.ATR[a]}${extra}`), campo, el("b", { "data-total": a }, finais[a]), el("b", { "data-mod": a }, sinal(mod(finais[a])))];
        }));
      const avisos = [];
      if (c.metodo === "compra") avisos.push(el("p", { class: custo > 27 ? "nok" : "dica" }, `Pontos gastos: ${custo}/27`));
      if (c.metodo === "padrao") {
        const usados = Object.values(c.base).map(Number).sort((x, y) => y - x).join(",");
        if (usados !== C.PADRAO.join(",")) avisos.push(el("p", { class: "nok" }, "Use cada valor do conjunto padrão uma vez: 15, 14, 13, 12, 10, 8."));
      }
      bloco("Atributos", metodo, tabela, ...avisos);
      function atualizarTotais() {
        const t = C.atributos(c, f.nivel || 1, cls);
        for (const a of Object.keys(C.ATR)) {
          escolhas.querySelector(`[data-total=${a}]`).textContent = t[a];
          escolhas.querySelector(`[data-mod=${a}]`).textContent = sinal(mod(t[a]));
        }
      }

      // Melhorias de atributo e talentos
      if (ct.melhorias.length) {
        c.melhorias = ct.melhorias.map((_, i) => c.melhorias[i] || { tipo: "+2", a: "", b: "", talento: "" });
        const linhas = ct.melhorias.map((m, i) => {
          const e = c.melhorias[i];
          const atrs = Object.keys(C.ATR).map((a) => [a, nomeAtr(a)]);
          const partes = [selecao(`c-mel-${i}-tipo`, `Nível ${m.nivel}${m.epico ? " (Dádiva Épica)" : ""}`,
            m.epico ? [["talento", "Dádiva Épica"], ["+2", "+2 num atributo"]] : [["+2", "+2 num atributo"], ["+1+1", "+1 em dois"], ["talento", "Talento"]],
            e.tipo, (v) => { c.melhorias[i] = { tipo: v, a: "", b: "", talento: "" }; mudou(); }, "—")];
          if (e.tipo === "+2" || e.tipo === "+1+1") partes.push(selecao(`c-mel-${i}-a`, e.tipo === "+2" ? "+2 em" : "+1 em", atrs, e.a, (v) => { e.a = v; mudou(); }, "—"));
          if (e.tipo === "+1+1") partes.push(selecao(`c-mel-${i}-b`, "+1 em", atrs.filter(([a]) => a !== e.a), e.b, (v) => { e.b = v; mudou(); }, "—"));
          if (e.tipo === "talento") {
            const lista = dados.talentos.filter((t) => (m.epico ? t.categoria === "Dádiva Épica" : ["Geral", "Origem", "Dragonlance"].includes(t.categoria) || t.categoria === "Estilo de Luta") && t.nivel_minimo <= m.nivel);
            partes.push(selecao(`c-mel-${i}-t`, "Talento", lista.map((t) => [t.nome, `${t.nome} · ${t.categoria}`]), e.talento, (v) => { e.talento = v; mudou(); }));
            partes.push(selecao(`c-mel-${i}-a`, "+1 do talento em", atrs, e.a, (v) => { e.a = v; mudou(); }, "(nenhum)"));
          }
          return el("div", { class: "grade", style: "--cols:3" }, ...partes);
        });
        bloco("Melhorias de atributo e talentos", ...linhas);
      }

      // Escolhas da classe
      if (cls) {
        const partes = [];
        const q = cls.pericias_escolha.quantidade;
        const doAntecedente = new Set([...(ant?.pericias || []), ...c.pericias_especie]);
        c.pericias_classe = c.pericias_classe.filter((p) => cls.pericias_escolha.de.includes(p) && !doAntecedente.has(p));
        partes.push(el("p", {}, `Perícias da classe: escolha ${q}`, contador(c.pericias_classe.length, q)),
          caixas("c-per", cls.pericias_escolha.de.filter((p) => !doAntecedente.has(p)).map((p) => [p, perNome(p)]), c.pericias_classe, q, (v) => { c.pericias_classe = v; mudou(); }, 3));
        if (doAntecedente.size) partes.push(el("p", { class: "dica" }, `Já treinadas pela origem: ${[...doAntecedente].map(perNome).join(", ")}`));
        if (ct.especialidades) {
          const treinadas = [...new Set([...doAntecedente, ...c.pericias_classe])];
          c.especialidades = c.especialidades.filter((p) => treinadas.includes(p));
          partes.push(el("p", {}, `Especialização (Expertise): escolha ${ct.especialidades}`, contador(c.especialidades.length, ct.especialidades)),
            caixas("c-esp", treinadas.map((p) => [p, perNome(p)]), c.especialidades, ct.especialidades, (v) => { c.especialidades = v; mudou(); }, 3));
        }
        if (ct.estilo) {
          partes.push(selecao("c-estilo", "Estilo de Luta", dados.talentos.filter((t) => t.categoria === "Estilo de Luta").map((t) => [t.nome, t.nome]), c.estilo_de_luta, (v) => { c.estilo_de_luta = v; mudou(); }));
        }
        if (ct.invocacoes) {
          const lista = dados.invocacoes.filter((x) => x.nivel_minimo <= n);
          c.invocacoes = c.invocacoes.filter((x) => lista.some((y) => y.nome === x));
          partes.push(el("p", {}, `Invocações Místicas: escolha ${ct.invocacoes}`, contador(c.invocacoes.length, ct.invocacoes)),
            caixas("c-inv", lista.map((x) => [x.nome, x.nome, x.texto.slice(0, 400)]), c.invocacoes, ct.invocacoes, (v) => { c.invocacoes = v; mudou(); }));
        }
        if (ct.metamagias) {
          partes.push(el("p", {}, `Metamagias: escolha ${ct.metamagias}`, contador(c.metamagias.length, ct.metamagias)),
            caixas("c-meta", dados.metamagias.map((x) => [x.nome, x.nome, x.texto.slice(0, 400)]), c.metamagias, ct.metamagias, (v) => { c.metamagias = v; mudou(); }));
        }
        bloco(`Escolhas de ${cls.nome_pt}`, ...partes);
      }

      // Escolhas da subclasse
      if (ct.sub) {
        const sub = ct.sub;
        const partes = [];
        for (const e of ct.escolhas_sub) {
          partes.push(selecao(`c-sub-${e.id}`, `${e.rotulo} (nível ${e.nivel})`, e.opcoes.map((o) => [o, o]), c.sub_escolhas[e.id] || "",
            (v) => { c.sub_escolhas = { ...c.sub_escolhas, [e.id]: v }; mudou(); }));
        }
        if (ct.pericias_sub) {
          const q = ct.pericias_sub.quantidade;
          const jaTem = new Set([...(ant?.pericias || []), ...c.pericias_especie, ...c.pericias_classe]);
          const opcoes = (ct.pericias_sub.todas ? Object.keys(R.PER) : cls.pericias_escolha.de).filter((p) => !jaTem.has(p));
          c.pericias_sub = (c.pericias_sub || []).filter((p) => opcoes.includes(p));
          partes.push(el("p", {}, sub.nome === "College of Lore" ? "Bonus Proficiencies: escolha 3 perícias" : "Student of War: escolha 1 perícia", contador(c.pericias_sub.length, q)),
            caixas("c-per-sub", opcoes.map((p) => [p, perNome(p)]), c.pericias_sub, q, (v) => { c.pericias_sub = v; mudou(); }, 3));
        }
        if (sub.nome === "Battle Master") {
          const ferr = el("input", { id: "c-ferr-sub", value: c.ferramenta_sub || "", maxlength: 60, list: "lista-ferramentas-sub", placeholder: "Ex.: Smith's Tools", disabled: !editavel });
          ferr.addEventListener("input", () => { c.ferramenta_sub = ferr.value; recalcular(); desenharFolha(); marcarEdicao(); });
          partes.push(el("label", { for: "c-ferr-sub" }, "Student of War: ferramentas de artesão", ferr),
            el("datalist", { id: "lista-ferramentas-sub" }, ...["Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies", "Carpenter's Tools", "Cartographer's Tools",
              "Cobbler's Tools", "Cook's Utensils", "Glassblower's Tools", "Jeweler's Tools", "Leatherworker's Tools", "Mason's Tools", "Painter's Supplies",
              "Potter's Tools", "Smith's Tools", "Tinker's Tools", "Weaver's Tools", "Woodcarver's Tools"].map((t) => el("option", { value: t }))));
        }
        if (ct.manobras) {
          c.manobras = (c.manobras || []).filter((m) => dados.manobras.some((x) => x.nome === m));
          partes.push(el("p", {}, `Manobras: escolha ${ct.manobras}`, contador(c.manobras.length, ct.manobras),
            el("span", { class: "dica" }, ` · Dado de superioridade d${n >= 18 ? 12 : n >= 10 ? 10 : 8}, ${n >= 15 ? 6 : n >= 7 ? 5 : 4} por descanso curto`)),
          caixas("c-manobras", dados.manobras.map((m) => [m.nome, m.nome, m.texto.slice(0, 400)]), c.manobras, ct.manobras, (v) => { c.manobras = v; mudou(); }));
        }
        if (ct.estilos_extras) {
          partes.push(selecao("c-estilo-2", "Additional Fighting Style (nível 7)",
            dados.talentos.filter((t) => t.categoria === "Estilo de Luta" && t.nome !== c.estilo_de_luta).map((t) => [t.nome, t.nome]),
            c.estilo_de_luta_2, (v) => { c.estilo_de_luta_2 = v; mudou(); }));
        }
        ct.magias_escolha.forEach((e, i) => {
          const opcoes = C.opcoesDeMagiaExtra(e, dados, Math.max(ct.circulo, e.niveis.includes(0) ? 0 : 1));
          const atuais = (c.magias_extra?.[i] || []).filter((x) => opcoes.some((s) => s.nome === x));
          const rotulo = e.preparada
            ? `Magical Discoveries (nível ${e.nivel}): ${e.quantidade} magia(s) de ${e.classes.join(", ")}, sempre preparadas`
            : `${e.escola} grátis no grimório (nível ${e.nivel}): ${e.quantidade}`;
          partes.push(el("details", { open: atuais.length < e.quantidade }, el("summary", {}, rotulo, contador(atuais.length, e.quantidade)),
            caixas(`c-mextra-${i}`, opcoes.map((s) => [s.nome, `${s.nome} (${s.nivel ? s.nivel + "º" : "truque"})`, s.texto.slice(0, 400)]), atuais, e.quantidade,
              (v) => { const lista = [...(c.magias_extra || [])]; lista[i] = v; c.magias_extra = lista; mudou(); })));
        });
        const sempre = C.magiasDaSubclasse(sub, n, c);
        if (sempre.length) partes.push(el("p", { class: "dica" }, `Magias sempre preparadas: ${sempre.join(", ")}`));
        if (sub.conjuracao) partes.push(el("p", { class: "dica" }, `${sub.nome} conjura magias da lista de ${sub.conjuracao.lista} usando ${C.ATR[sub.conjuracao.atributo]}. Escolha-as em Magias, abaixo.`));
        if (!partes.length) partes.push(el("p", { class: "dica" }, "Esta subclasse não tem escolhas até este nível; as características estão na Folha."));
        bloco(`Escolhas de ${sub.nome}`, ...partes);
      }

      // Equipamento
      const armaduras = dados.armaduras.filter((a) => a.tipo !== "escudo");
      const prof = (cls?.armaduras || []).join(" ").toLowerCase();
      const aviso = (a) => (a.tipo !== "escudo" && !prof.includes(a.tipo === "leve" ? "light" : a.tipo === "média" ? "medium" : "heavy") ? " — sem proficiência" : "");
      const equip = [
        el("div", { class: "grade" },
          selecao("c-armadura", "Armadura", armaduras.map((a) => [a.nome, `${a.nome} (${a.tipo}, CA ${a.ca})${aviso(a)}`]), c.armadura, (v) => { c.armadura = v; mudou(); }, "Sem armadura"),
          (() => {
            const cx = el("input", { type: "checkbox", id: "c-escudo", checked: c.escudo, disabled: !editavel });
            cx.addEventListener("change", () => { c.escudo = cx.checked; mudou(); });
            return el("label", { class: "check", for: "c-escudo", style: "align-self:end" }, cx, `Escudo (+2 CA)${prof.includes("shield") ? "" : " — sem proficiência"}`);
          })()),
      ];
      for (const [cat, rotulo] of [["simple", "Armas simples"], ["martial", "Armas marciais"]]) {
        const lista = dados.armas.filter((w) => w.categoria === cat);
        const escolhidas = c.armas.filter((x) => lista.some((w) => w.nome === x));
        equip.push(el("details", { open: escolhidas.length > 0 }, el("summary", {}, `${rotulo} (${escolhidas.length})`),
          caixas(`c-armas-${cat}`, lista.map((w) => [w.nome, `${w.nome} ${w.dano}`, `${w.tipo_dano}; ${w.propriedades.join(", ")}; maestria ${w.maestria.join(", ")}`]), c.armas, null,
            (v) => { c.armas = [...c.armas.filter((x) => !lista.some((w) => w.nome === x)), ...v.filter((x) => lista.some((w) => w.nome === x))]; mudou(); }, 2)));
      }
      if (ct.maestrias) {
        c.maestrias = c.maestrias.filter((x) => c.armas.includes(x));
        equip.push(el("p", {}, `Maestria em armas: escolha ${ct.maestrias} das suas armas`, contador(c.maestrias.length, ct.maestrias)),
          c.armas.length ? caixas("c-maestria", c.armas.map((x) => [x, `${x} (${C.achar(dados.armas, x)?.maestria.join(", ")})`]), c.maestrias, ct.maestrias, (v) => { c.maestrias = v; mudou(); }) : el("p", { class: "dica" }, "Escolha armas acima."));
      }
      bloco("Equipamento", ...equip);

      // Magias
      if (ct.conjurador) {
        const sempre = C.magiasDaSubclasse(ct.sub, n, c);
        const lista = dados.magias.filter((s) => ct.lista_magias.includes(s.nome) && s.nivel <= ct.circulo && !sempre.includes(s.nome));
        c.magias = c.magias.filter((nome) => lista.some((s) => s.nome === nome));
        const truques = c.magias.filter((x) => C.achar(dados.magias, x)?.nivel === 0);
        const preparadas = c.magias.filter((x) => C.achar(dados.magias, x)?.nivel > 0);
        const grupos = {};
        for (const s of lista) (grupos[s.nivel] ||= []).push(s);
        const partes = [el("p", {}, "Truques", contador(truques.length, ct.truques), " · Magias preparadas", contador(preparadas.length, ct.preparadas),
          el("span", { class: "dica" }, ` · até o ${ct.circulo}º círculo`))];
        for (const [nv, ss] of Object.entries(grupos)) {
          const limite = nv === "0" ? ct.truques : ct.preparadas;
          const atuais = nv === "0" ? truques : preparadas;
          const marcadosAqui = c.magias.filter((x) => ss.some((s) => s.nome === x));
          const cheio = atuais.length >= limite;
          const grade = el("div", { class: "grade", style: "--cols:2" });
          ss.forEach((s, i) => {
            const marcado = marcadosAqui.includes(s.nome);
            const cx = el("input", { type: "checkbox", id: `c-mag-${nv}-${i}`, checked: marcado, disabled: !editavel || (cheio && !marcado) });
            cx.addEventListener("change", () => { c.magias = cx.checked ? [...c.magias, s.nome] : c.magias.filter((x) => x !== s.nome); mudou(); });
            grade.append(el("label", { class: "check", for: `c-mag-${nv}-${i}`, title: `${s.escola} · ${s.tempo} · ${s.alcance} · ${s.componentes}${s.concentracao ? " · concentração" : ""}${s.texto ? "\n\n" + s.texto.slice(0, 600) : ""}` }, cx, s.nome));
          });
          partes.push(el("details", { open: marcadosAqui.length > 0 || nv === "0" || nv === "1" }, el("summary", {}, `${nv === "0" ? "Truques" : nv + "º círculo"} (${marcadosAqui.length})`), grade));
        }
        bloco("Magias", ...partes);
      }
      escolhas.append(el("details", { class: "dica licenca" }, el("summary", {}, "Licença e fontes"),
        el("p", {}, "Regras e textos do SRD 5.2. As opções do Livro do Jogador 2024 e de Dragonlance que não estão no SRD trazem só os dados mecânicos (o texto completo está nos livros)."),
        el("p", {}, dados.licenca)));
    }

    // ---------- em jogo ----------
    function numero(id, rotulo, valor, min, max, aoMudar) {
      const i = el("input", { type: "number", id, min, max, value: valor, disabled: !editavel });
      i.addEventListener("input", () => { aoMudar(Math.max(min, Math.min(max, parseInt(i.value, 10) || 0))); desenharFolha(); marcarEdicao(); });
      return el("label", { for: id }, rotulo, i);
    }
    function texto(id, rotulo, valor, linhas, aoMudar) {
      const t = el("textarea", { id, rows: linhas, disabled: !editavel }, valor || "");
      t.addEventListener("input", () => { aoMudar(t.value); marcarEdicao(); });
      return el("label", { for: id }, rotulo, t);
    }

    function desenharEmJogo() {
      emJogo.replaceChildren();
      f.salvaguardas_morte ||= { sucessos: 0, falhas: 0 };
      emJogo.append(el("div", { class: "grade", style: "--cols:3" },
        numero("j-pv", `PV (máx. ${f.pv_max})`, f.pv_atual, 0, f.pv_max, (v) => (f.pv_atual = v)),
        numero("j-temp", "PV temporários", f.pv_temp || 0, 0, 999, (v) => (f.pv_temp = v)),
        numero("j-dv", `Dados de vida (${f.dado_de_vida})`, f.dados_de_vida_restantes ?? f.nivel, 0, f.nivel || 1, (v) => (f.dados_de_vida_restantes = v)),
        numero("j-exa", "Exaustão", f.exaustao || 0, 0, 6, (v) => (f.exaustao = v)),
        numero("j-ms", "Morte: sucessos", f.salvaguardas_morte.sucessos, 0, 3, (v) => (f.salvaguardas_morte.sucessos = v)),
        numero("j-mf", "Morte: falhas", f.salvaguardas_morte.falhas, 0, 3, (v) => (f.salvaguardas_morte.falhas = v)),
      ));
      const insp = el("input", { type: "checkbox", id: "j-insp", checked: !!f.inspiracao_heroica, disabled: !editavel });
      insp.addEventListener("change", () => { f.inspiracao_heroica = insp.checked; marcarEdicao(); });
      emJogo.append(el("label", { class: "check", for: "j-insp" }, insp, "Inspiração Heroica"));
      emJogo.append(el("p", { class: "dica" }, "Condições"), caixas("j-cond", CONDICOES.map((x) => [x, x]), f.condicoes || [], null, (v) => { f.condicoes = v; desenharEmJogo(); desenharFolha(); marcarEdicao(); }, 3));
      const espacos = (f.conjuracao?.espacos_max || []).map((mx, i) => [mx, i]).filter(([mx]) => mx > 0);
      if (espacos.length) {
        emJogo.append(el("p", { class: "dica" }, "Espaços de magia gastos"), el("div", { class: "grade", style: "--cols:5" },
          ...espacos.map(([mx, i]) => numero(`j-esp-${i}`, `${i + 1}º (de ${mx})`, f.conjuracao.espacos_usados[i] || 0, 0, mx, (v) => (f.conjuracao.espacos_usados[i] = v)))));
      }
      if (f.recursos?.length) {
        emJogo.append(el("p", { class: "dica" }, "Usos restantes"), el("div", { class: "grade", style: "--cols:2" },
          ...f.recursos.map((r, i) => numero(`j-rec-${i}`, `${r.nome} (de ${r.maximo}, ${r.recupera === "curto" ? "desc. curto" : r.recupera === "longo" ? "desc. longo" : "não volta"})`, r.atual, 0, r.maximo, (v) => (r.atual = v)))));
      }
      f.moedas ||= { pc: 0, pp: 0, pe: 0, po: 0, pl: 0 };
      emJogo.append(
        texto("j-inv", "Inventário (um item por linha)", f.inventario, 4, (v) => (f.inventario = v)),
        el("div", { class: "grade", style: "--cols:5" }, ...["pc", "pp", "pe", "po", "pl"].map((k) => numero(`j-${k}`, k.toUpperCase(), f.moedas[k] || 0, 0, 999999, (v) => (f.moedas[k] = v)))),
        texto("j-apar", "Aparência e personalidade", f.aparencia_e_personalidade, 3, (v) => (f.aparencia_e_personalidade = v)),
        texto("j-notas", "Notas", f.notas, 3, (v) => (f.notas = v)),
      );
    }

    // ---------- folha (calculada) ----------
    function desenharFolha() {
      folha.replaceChildren();
      if (!f.classe) { folha.append(el("p", { class: "dica" }, "Escolha espécie, antecedente e classe em \"Montar pelas regras\".")); return; }
      const p = R.prof(f);
      const linha = (rotulo, valor) => el("div", { class: "estat" }, el("span", { class: "dica" }, rotulo), el("b", {}, valor));
      folha.append(el("p", {}, el("b", {}, f.nome || "Sem nome"), ` — ${f.especie} · ${f.classe} ${f.nivel}${f.subclasse ? ` · ${f.subclasse}` : ""} · ${f.antecedente}`));
      folha.append(el("div", { class: "estats" },
        linha("CA", f.ca), linha("PV", `${f.pv_atual}/${f.pv_max}`), linha("Iniciativa", sinal(R.iniciativa(f))),
        linha("Deslocamento", f.deslocamento), linha("Proficiência", sinal(p)), linha("Percepção passiva", 10 + R.bonusTeste(f, "pericia", "percepcao") + 2 * (f.exaustao || 0))));
      folha.append(el("div", { class: "atrs" }, ...Object.keys(C.ATR).map((a) => el("div", { class: "atr" },
        el("span", { class: "dica" }, C.ATR_EN[a]), el("b", {}, sinal(mod(f.atributos[a]))), el("span", {}, f.atributos[a]),
        el("span", { class: "dica", title: "Salvaguarda" }, `salv. ${sinal(R.bonusTeste({ ...f, exaustao: 0 }, "salvaguarda", a))}${f.salvaguardas_proficientes.includes(a) ? " ●" : ""}`)))));
      folha.append(el("h4", {}, "Perícias"), el("div", { class: "pericias" }, ...Object.entries(R.PER).map(([k, [a, n]]) => {
        const marca = f.pericias_especialista.includes(k) ? "◆" : f.pericias_proficientes.includes(k) ? "●" : "";
        return el("div", { class: "per" + (marca ? " treinada" : "") }, el("span", {}, `${marca} ${n} `, el("span", { class: "dica" }, a)), el("b", {}, sinal(R.bonusTeste({ ...f, exaustao: 0 }, "pericia", k))));
      })), el("p", { class: "dica" }, "● proficiente · ◆ especialista"));
      if (f.ataques?.length) {
        folha.append(el("h4", {}, "Ataques"), el("div", { class: "lista-ataques" }, ...f.ataques.map((a) => el("div", { class: "ataque-linha" },
          el("b", {}, a.nome), el("span", {}, `${sinal(R.bonusAtaque(f, a))} · ${R.danoAtaque(f, a)} ${a.tipo_dano || ""}`), a.notas ? el("span", { class: "dica" }, a.notas) : null))));
      }
      if (f.valores_da_classe?.length) folha.append(el("p", { class: "dica" }, f.valores_da_classe.join(" · ")));
      if (f.conjuracao?.atributo) {
        const cd = 8 + p + mod(f.atributos[f.conjuracao.atributo]);
        folha.append(el("h4", {}, "Magia"), el("p", {}, `CD ${cd} · ataque ${sinal(p + mod(f.atributos[f.conjuracao.atributo]))} · ${C.ATR[f.conjuracao.atributo]}`));
        const nomes = (f.magias_lista || f.criacao?.magias || []).map((x) => C.achar(dados.magias, x)).filter(Boolean);
        folha.append(...nomes.map((s) => el("details", { class: "item-regra" },
          el("summary", {}, `${s.nome} `, el("span", { class: "dica" }, `${s.nivel ? s.nivel + "º círculo" : "truque"} · ${s.escola}`)),
          el("p", { class: "dica" }, `${s.tempo} · ${s.alcance} · ${s.componentes} · ${s.duracao}${s.concentracao ? " (concentração)" : ""}${s.ritual ? " · ritual" : ""}`),
          el("p", { class: "texto-regra" }, s.texto || "Texto completo no Livro do Jogador (2024)."))));
        if (!nomes.length && f.conjuracao.magias) folha.append(el("p", { style: "white-space:pre-wrap" }, f.conjuracao.magias));
      } else if (f.magias_lista?.length) {
        // Subclasses que dão magias sem ser conjuradoras (Psi Warrior, Warrior of Shadow, Wild Heart).
        folha.append(el("h4", {}, "Magias da subclasse"), ...f.magias_lista.map((x) => C.achar(dados.magias, x)).filter(Boolean).map((s) => el("details", { class: "item-regra" },
          el("summary", {}, `${s.nome} `, el("span", { class: "dica" }, `${s.nivel ? s.nivel + "º círculo" : "truque"} · ${s.escola}`)),
          el("p", { class: "texto-regra" }, s.texto || "Texto completo no Livro do Jogador (2024)."))));
      }
      const lista = f.caracteristicas_lista || [];
      if (lista.length) {
        folha.append(el("h4", {}, "Características"), ...lista.map((x) => el("details", { class: "item-regra" },
          el("summary", {}, `${x.nome} `, el("span", { class: "dica" }, x.origem)),
          el("p", { class: "texto-regra" }, x.texto || "Texto completo no Livro do Jogador (2024)."))));
      }
      if (f.proficiencias_e_idiomas) folha.append(el("h4", {}, "Proficiências"), el("p", { class: "dica", style: "white-space:pre-wrap" }, f.proficiencias_e_idiomas));
    }

    // ---------- salvar ----------
    if (editavel) {
      const arquivo = el("input", { type: "file", accept: "application/json", hidden: true });
      arquivo.addEventListener("change", async () => {
        try {
          const lido = JSON.parse(await arquivo.files[0].text());
          render(alvo, { ...fichaVazia(""), ...lido }, opcoes);
          marcarEdicao();
        } catch { opcoes.aoErro?.("Arquivo de ficha inválido"); }
      });
      const salvar = el("button", { type: "button" }, "Salvar ficha");
      salvar.addEventListener("click", () => {
        f.nome = nome.value.trim();
        if (!f.nome) return opcoes.aoErro?.("Dê um nome ao personagem");
        recalcular();
        opcoes.aoSalvar(structuredClone(f));
      });
      const exportar = el("button", { type: "button", class: "secundario" }, "Exportar");
      exportar.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(JSON.stringify(f, null, 2)); opcoes.aoAviso?.("Ficha copiada (JSON). Cole num arquivo para guardar."); }
        catch { opcoes.aoErro?.("Não consegui copiar a ficha"); }
      });
      const importar = el("button", { type: "button", class: "secundario" }, "Importar");
      importar.addEventListener("click", () => arquivo.click());
      barra.append(salvar, exportar, importar, arquivo);
    }

    desenharEscolhas();
    desenharEmJogo();
    desenharFolha();
  }

  return { render };
})();
