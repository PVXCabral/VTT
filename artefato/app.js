// Liga a mesa às capacidades do artefato: db (estado compartilhado), room
// (pedidos de rolagem e narração ao vivo), user (quem é quem) e sample (o mestre).
"use strict";
{
  const R = Regras;
  const $ = (s) => document.querySelector(s);
  const ROLAR_SEGUNDOS = 45;

  // ---------- estado local ----------
  let db = null, room = null, user = null, sample = null;
  let eu = null, souDono = false, possoEscrever = true;
  let estado = {};          // mesa/estado (público)
  let fichas = {};          // uid -> ficha
  let acoes = {};           // uid -> {rodada, texto}
  let nomes = {};           // uid -> nome no Claude
  let online = new Set();   // uids com a página aberta
  let modo = "acao";
  let narracaoAoVivo = null;
  let pedidoAtual = null;
  let fichaAberta = null;
  const renderizados = new Set();
  // Só do anfitrião:
  let privado = { orientacao: "", resumo: "", segredos: [], criaturas: {} };
  let historico = [];       // [{n, entrada, saida}]
  let livro = null;         // {nome, capitulos, indice} — só no navegador do anfitrião
  let srd = null;           // regras de D&D 2024 (dnd2024.json)
  let rodando = false, controle = null;
  const pendentes = new Map(); // id do pedido de rolagem -> {uid, resolver}

  // ---------- utilidades ----------
  function aviso(texto, erro = false) {
    const a = $("#aviso");
    a.textContent = texto;
    a.className = "aviso visivel" + (erro ? " erro" : "");
    clearTimeout(aviso.t);
    aviso.t = setTimeout(() => (a.className = "aviso"), 4000);
  }
  function faixa(texto) { const f = $("#faixa"); f.textContent = texto || ""; f.hidden = !texto; }
  const nomeDe = (uid) => nomes[uid] || "Jogador";

  const filas = new Map();
  function gravar(caminho, dados) {
    // Uma escrita por vez em cada documento.
    const anterior = filas.get(caminho) || Promise.resolve();
    const proxima = anterior.catch(() => {}).then(() => db.doc(caminho).set(dados));
    filas.set(caminho, proxima);
    return proxima;
  }

  function sanearFicha(f) {
    const base = fichaVazia("");
    const x = { ...base, ...(f || {}) };
    x.atributos = { ...base.atributos, ...(f?.atributos || {}) };
    x.conjuracao = { ...base.conjuracao, ...(f?.conjuracao || {}) };
    x.conjuracao.espacos_max = [...(x.conjuracao.espacos_max || []), ...Array(9).fill(0)].slice(0, 9).map((n) => +n || 0);
    x.conjuracao.espacos_usados = [...(x.conjuracao.espacos_usados || []), ...Array(9).fill(0)].slice(0, 9).map((n) => +n || 0);
    x.moedas = { ...base.moedas, ...(f?.moedas || {}) };
    x.salvaguardas_morte = { ...base.salvaguardas_morte, ...(f?.salvaguardas_morte || {}) };
    for (const k of ["ataques", "recursos", "condicoes", "pericias_proficientes", "pericias_especialista", "salvaguardas_proficientes"]) {
      if (!Array.isArray(x[k])) x[k] = [];
    }
    for (const k of ["nivel", "ca", "pv_max", "pv_atual", "pv_temp", "exaustao", "dados_de_vida_restantes", "bonus_iniciativa_extra"]) x[k] = +x[k] || 0;
    x.nivel = Math.min(20, Math.max(1, x.nivel));
    x.pv_max = Math.max(1, x.pv_max);
    x.nome = String(x.nome || "Sem nome").slice(0, 60);
    return x;
  }

  // ---------- feed ----------
  function el2(tag, cls, ...filhos) { return el(tag, cls ? { class: cls } : {}, ...filhos); }

  function dadosHtml(lista, usado) {
    let marcou = false;
    return (lista || []).map((v) => {
      const desc = lista.length > 1 && (v !== usado || marcou);
      if (!desc) marcou = true;
      return el2("span", "dado" + (desc ? " descartado" : ""), v);
    });
  }
  const resultado = (s) => (s === true ? el2("span", "ok", "sucesso") : s === false ? el2("span", "nok", "falha") : null);

  function noDoEvento(ev) {
    if (ev.oculto) return null; // escondido pelo anfitrião
    const mec = (...f) => el2("div", "ev mecanica", ...f);
    const motivo = ev.motivo ? el2("span", "motivo", `(${ev.motivo})`) : null;
    switch (ev.tipo) {
      case "narracao": return el2("div", "ev narracao", ev.texto);
      case "acao": return el2("div", "ev acao", el2("span", "quem", `${ev.quem}: `), ev.texto);
      case "capitulo": return el("div", { class: "ev capitulo" },
        el2("div", "capitulo-titulo", `Fim do capítulo${ev.fim ? " " + ev.fim : ""}${ev.titulo ? " · " + ev.titulo : ""}`),
        ev.cliffhanger ? el2("p", "capitulo-gancho", ev.cliffhanger) : null);
      case "capitulo_inicio": return el("div", { class: "ev capitulo inicio" },
        el2("div", "capitulo-titulo", `Capítulo ${ev.n} · ${ev.titulo}`));
      case "passou": return el2("div", "ev passou", `${ev.quem} passa a vez e acompanha o grupo.`);
      case "chat": return el2("div", "ev chat", el2("span", "quem", `${nomeDe(ev.por)}: `), ev.texto);
      case "sistema": return el2("div", "ev sistema", ev.texto);
      case "rolagem": return mec(el2("span", "quem", ev.quem), ev.descricao, ...dadosHtml(ev.dados, ev.total - ev.bonus),
        `${R.sinal(ev.bonus)} =`, el2("span", "total", ev.total), ev.cd != null ? `CD ${ev.cd}` : null, resultado(ev.sucesso), motivo);
      case "ataque": return mec(el2("span", "quem", ev.quem), `${ev.ataque} → ${ev.alvo}`, ...dadosHtml(ev.dados, ev.natural),
        `${R.sinal(ev.bonus)} =`, el2("span", "total", ev.total),
        ev.critico ? el2("span", "ok", "crítico") : ev.acertou ? el2("span", "ok", "acertou") : el2("span", "nok", "errou"),
        ev.acertou ? `${ev.dano} de dano (${ev.detalhe_dano})` : null, ev.efeito ? el2("b", null, ev.efeito) : null);
      case "dano": return mec(`Dano${ev.tipo_dano ? " " + ev.tipo_dano : ""}:`, el2("span", "total", ev.total), `(${ev.detalhe})`,
        (ev.alvos || []).map((a) => `${a.nome} −${a.dano}${a.efeito ? ` (${a.efeito})` : ""}`).join(" · "), motivo);
      case "cura": return mec(el2("span", "quem", ev.quem), ev.temporarios ? "recebe PV temporários:" : "recupera",
        el2("span", "total ok", ev.valor), `(${ev.detalhe})`, ev.efeito || null, motivo);
      case "rolagem_livre": return mec(el2("span", "quem", ev.quem || nomeDe(ev.por)), `rola ${ev.expressao}:`, ev.detalhe, "=", el2("span", "total", ev.total), motivo);
      case "morte": return mec(el2("span", "quem", ev.quem), "salvaguarda contra a morte:", el2("span", "dado", ev.natural),
        el2("b", null, ev.efeito), `(${ev.sucessos} sucessos, ${ev.falhas} falhas)`);
      case "combate": return mec(el2("b", null, "Combate!"), "Iniciativa: " + (ev.ordem || []).map((p) => `${p.nome} ${p.iniciativa}`).join(", "));
      case "fim_combate": return el2("div", "ev sistema", "O combate terminou.");
      case "criaturas": return el2("div", "ev sistema", `Entram em cena: ${(ev.nomes || []).join(", ")}`);
      case "diario": return el2("div", "ev sistema", `Diário: ${ev.texto}`);
      default: return null;
    }
  }

  // O que veio antes do último recomeço fica escondido (dá para mostrar de novo).
  let tRecomeco = 0;
  function arquivarAntesDoRecomeco(docs) {
    for (const d of docs) if (d.data().recomeco) tRecomeco = Math.max(tRecomeco, d.data().t || 0);
    if (!tRecomeco) return;
    const feed = $("#feed");
    for (const no of feed.querySelectorAll(".ev[data-t]")) no.classList.toggle("arquivado", +no.dataset.t < tRecomeco);
    let botao = $("#ver-arquivo");
    if (!botao) {
      botao = el("button", { id: "ver-arquivo", type: "button", class: "secundario mini", onclick: () => {
        feed.classList.toggle("mostrar-arquivo");
        botao.textContent = feed.classList.contains("mostrar-arquivo") ? "Esconder o registro anterior ao recomeço" : "Mostrar o registro anterior ao recomeço";
      } }, "Mostrar o registro anterior ao recomeço");
    }
    const primeiro = [...feed.querySelectorAll(".ev[data-t]")].find((n) => +n.dataset.t >= tRecomeco);
    if (primeiro) feed.insertBefore(botao, primeiro); else feed.prepend(botao);
  }

  function adicionarEventos(docs) {
    const feed = $("#feed");
    const noFim = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
    let algum = false;
    for (const d of docs) {
      if (renderizados.has(d.id)) continue;
      const no = noDoEvento(d.data() || {});
      renderizados.add(d.id);
      if (!no) continue;
      no.dataset.id = d.id;
      // Mantém a ordem por tempo, mesmo que um evento chegue atrasado.
      const t = d.data().t || 0;
      no.dataset.t = t;
      let depois = null;
      for (const filho of feed.querySelectorAll(".ev[data-t]")) if (+filho.dataset.t > t) { depois = filho; break; }
      if (narracaoAoVivo && !depois) depois = narracaoAoVivo;
      feed.insertBefore(no, depois);
      algum = true;
    }
    if (algum) {
      $("#vazio")?.remove();
      if (noFim) feed.scrollTop = feed.scrollHeight;
    }
  }

  async function log(ev) {
    if (!db) return;
    const id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    await db.collection("log").doc(id).set({ ...ev, t: Date.now(), por: eu || null });
  }

  // ---------- desenho ----------
  function personagens() {
    const usados = {};
    return Object.entries(fichas).map(([uid, f]) => {
      let id = R.ident(f.nome), n = 2;
      while (usados[id]) id = `${R.ident(f.nome)}-${n++}`;
      usados[id] = true;
      return { uid, id, ficha: f, jogador: nomeDe(uid) };
    });
  }

  function desenhar() {
    $("#titulo").textContent = estado.titulo || "Mesa de D&D";
    document.title = estado.titulo ? `${estado.titulo} · Mesa de D&D` : "Mesa de D&D";
    desenharStatus();
    if (estado.erro && souDono) faixa(estado.erro);
    $("#aba-mestre").hidden = !souDono;
    $("#enviar").disabled = !possoEscrever || (modo === "acao" && (estado.fase !== "jogo" || !fichas[eu]));
    $("#passar").hidden = modo !== "acao";
    $("#passar").disabled = !possoEscrever || estado.fase !== "jogo" || !fichas[eu] || !!estado.ocupado || acoes[eu]?.rodada === estado.rodada;
    desenharGrupo();
    desenharCombate();
    desenharDiario();
    desenharMestre();
    const pf = $("#painel-ficha");
    if (!pf.hidden && !pf.dataset.editando) desenharFicha();
  }

  function desenharStatus() {
    const status = $("#status");
    status.classList.toggle("ocupado", !!estado.ocupado);
    if (estado.ocupado) status.textContent = estado.preparando ? `O mestre está preparando ${estado.preparando}…` : "O mestre está narrando…";
    else if (estado.fase !== "jogo") status.textContent = souDono ? "Prepare a mesa na aba Mestre e comece quando o grupo tiver fichas." : "Preparação: crie sua ficha. O anfitrião começa a aventura.";
    else {
      const faltam = Object.keys(fichas).filter((u) => online.has(u) && acoes[u]?.rodada !== estado.rodada).map((u) => fichas[u].nome);
      const resta = estado.prazo_ate && faltam.length ? Math.max(0, Math.ceil((estado.prazo_ate - Date.now()) / 1000)) : null;
      status.textContent = `Rodada ${estado.rodada}` + (faltam.length ? ` · aguardando: ${faltam.join(", ")}` : " · todos responderam") +
        (resta !== null && estado.prazo_rodada === estado.rodada ? ` · o mestre segue em ${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, "0")}` : "");
    }
  }

  async function renomearPersonagem(uid, nome) {
    nome = nome.trim().slice(0, 60);
    if (!nome || fichas[uid]?.nome === nome) return;
    try {
      await gravar(`fichas/${uid}`, sanearFicha({ ...(fichas[uid] || fichaVazia("")), nome }));
      aviso("Nome do personagem salvo.");
    } catch (e) { aviso("Não consegui salvar o nome: " + (e.message || e.code), true); }
  }

  // Painel do grupo, fixo no canto inferior esquerdo: quem está na mesa, com o
  // nome do personagem (editável por quem é dono e pelo anfitrião), PV e CA.
  function desenharGrupo() {
    const p = $("#grupo-lista");
    // Não redesenha enquanto alguém digita o nome de um personagem.
    if (p.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
    p.replaceChildren();
    const uids = [...new Set([...(eu ? [eu] : []), ...online, ...Object.keys(fichas)])];
    if (!uids.length) return p.append(el2("p", "dica", "Ninguém na mesa ainda."));
    uids.sort((a, b) => (b === eu) - (a === eu) || online.has(b) - online.has(a));
    for (const uid of uids) {
      const f = fichas[uid];
      const podeEditar = possoEscrever && (uid === eu || souDono);
      const id = `pers-${uid}`;
      const campo = el("input", { id, value: f?.nome || "", maxlength: 60, placeholder: podeEditar ? "Nome do personagem" : "(sem personagem)", disabled: !podeEditar, "aria-label": `Personagem de ${nomeDe(uid)}` });
      campo.addEventListener("change", () => renomearPersonagem(uid, campo.value));
      campo.addEventListener("keydown", (e) => { if (e.key === "Enter") campo.blur(); });
      const fr = f ? Math.max(0, Math.min(1, f.pv_atual / f.pv_max)) : 0;
      const acaoFeita = estado.fase === "jogo" && acoes[uid]?.rodada === estado.rodada;
      const passou = acaoFeita && acoes[uid].passou;
      p.append(el("div", { class: "membro" + (online.has(uid) ? "" : " fora") },
        el("div", { class: "linha" },
          el("span", { class: "pessoa-nome" }, el("span", { class: "ponto" + (online.has(uid) ? " vivo" : ""), title: online.has(uid) ? "online" : "offline" }),
            uid === eu ? `${nomeDe(uid)} (você)` : nomeDe(uid)),
          passou ? el2("span", "tag passou", "passou") : acaoFeita ? el2("span", "tag feito", "agiu") : null),
        campo,
        f ? el("div", { class: "membro-pv" },
          el("div", { class: "pv" + (fr <= 0.3 ? " baixo" : "") }, el("div", { style: `width:${fr * 100}%` })),
          el("span", {}, `${f.pv_atual}/${f.pv_max} · CA ${f.ca}`),
          el("button", { class: "secundario mini", onclick: () => { fichaAberta = uid; trocarAba("ficha"); } }, "ficha")) : null,
        f && (f.condicoes.length || f.exaustao) ? el2("div", "dica", [...f.condicoes, f.exaustao ? `exaustão ${f.exaustao}` : null].filter(Boolean).join(", ")) : null,
      ));
    }
  }

  function desenharFicha() {
    const painel = $("#painel-ficha");
    delete painel.dataset.editando;
    const alvo = fichaAberta || eu;
    const minha = alvo === eu;
    const ficha = fichas[alvo];
    const corpo = el2("div");
    painel.replaceChildren(
      el("div", { class: "linha" }, el2("h3", null, minha ? "Minha ficha" : `Ficha de ${ficha?.nome || ""}`),
        minha ? null : el("button", { class: "secundario mini", onclick: () => { fichaAberta = null; desenharFicha(); } }, "voltar à minha")),
      corpo);
    if (!eu) return corpo.append(el2("p", "dica", "Entre na sua conta do Claude para criar uma ficha."));
    if (!ficha && minha) corpo.before(el2("p", "dica", "Monte seu personagem pelas regras abaixo e clique em Salvar ficha."));
    EditorFicha.render(corpo, ficha || null, {
      editavel: possoEscrever && (minha || souDono),
      dados: srd,
      nomePadrao: "",
      aoErro: (t) => aviso(t, true),
      aoAviso: (t) => aviso(t),
      aoEditar: () => (painel.dataset.editando = "1"),
      aoSalvar: async (dados) => {
        try {
          await gravar(`fichas/${alvo}`, sanearFicha(dados));
          delete painel.dataset.editando;
          aviso("Ficha salva.");
          desenharFicha();
        } catch (e) { aviso("Não consegui salvar a ficha: " + (e.message || e.code), true); }
      },
    });
    corpo.addEventListener("input", () => (painel.dataset.editando = "1"));
  }

  function desenharCombate() {
    const p = $("#painel-combate");
    p.replaceChildren();
    const cb = estado.combate;
    if (cb) p.append(el2("h3", null, `Combate · rodada ${cb.rodada}`), el2("ol", null, ...cb.ordem.map((x) => el2("li", null, `${x.nome} (${x.iniciativa})`))));
    else p.append(el2("p", "dica", "Sem combate no momento."));
    const cr = estado.criaturas || [];
    if (cr.length) p.append(el2("h3", null, "Criaturas"), ...cr.map((c) => el2("div", "pj",
      el("div", { class: "linha" }, el2("span", "nome", c.nome), el2("span", "tag", c.aliado ? "aliado" : c.estado)),
      c.condicoes?.length ? el2("div", "dica", c.condicoes.join(", ")) : null)));
  }

  function desenharDiario() {
    const p = $("#painel-diario");
    p.replaceChildren(el2("h3", null, "Diário da campanha"));
    if (estado.cenario) p.append(el("details", { open: estado.fase !== "jogo" }, el2("summary", null, "Cenário"), el("p", { style: "white-space:pre-wrap" }, estado.cenario)));
    const d = estado.diario || [];
    p.append(d.length ? el2("ul", null, ...d.map((t, i) => el2("li", null, t,
      souDono ? el("button", { type: "button", class: "secundario mini", title: "Tirar do diário dos jogadores (vira anotação secreta)", onclick: () => apagarDoDiario(i) }, "×") : null)))
      : el2("p", "dica", "O mestre anota aqui os fatos importantes."));
    if (souDono && privado.segredos?.length) {
      p.append(el("details", {}, el2("summary", null, `Anotações secretas do mestre (${privado.segredos.length}) — só você vê`),
        el2("ul", null, ...privado.segredos.map((t) => el2("li", null, t)))));
    }
  }

  // Tira uma anotação do diário público e do feed. Vira anotação secreta, para o mestre não esquecer.
  async function apagarDoDiario(i) {
    if (!souDono) return;
    const texto = (estado.diario || [])[i];
    if (texto === undefined) return;
    estado.diario = estado.diario.filter((_, j) => j !== i);
    privado.segredos = [...(privado.segredos || []), texto].slice(-60);
    await mesa.salvarPrivado();
    await gravar("mesa/estado", { ...estado });
    const todos = await db.collection("log").orderBy("t", "desc").limit(1000).get().catch(() => null);
    for (const d of todos?.docs || []) if (d.data().tipo === "diario" && d.data().texto === texto) await db.doc(`log/${d.id}`).delete().catch(() => {});
    desenhar();
  }

  function desenharMestre() {
    if (!souDono) return;
    const ocioso = !estado.ocupado && !rodando;
    $("#m-comecar").hidden = estado.fase === "jogo";
    $("#m-resolver").hidden = estado.fase !== "jogo";
    $("#m-comecar").disabled = $("#m-resolver").disabled = $("#m-recontar").disabled = !ocioso || !sample;
    $("#m-recontar").hidden = estado.fase !== "jogo";
    $("#m-parar").hidden = !rodando;
    for (const [id, v] of [["m-titulo", estado.titulo], ["m-cenario", estado.cenario], ["m-orientacao", privado.orientacao]]) {
      const c = document.getElementById(id);
      if (document.activeElement !== c && !c.dataset.editado) c.value = v || "";
    }
    desenharLivro();
    $("#m-resumo").textContent = privado.resumo || "Ainda vazio. Depois de algumas rodadas, o mestre resume o começo da campanha aqui.";
  }

  function trocarAba(nome) {
    document.querySelectorAll(".abas button").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === nome));
    document.querySelectorAll(".painel").forEach((p) => (p.hidden = p.id !== `painel-${nome}`));
    if (nome === "ficha") desenharFicha();
  }

  // ---------- ações dos jogadores ----------
  async function enviarTexto() {
    const caixa = $("#texto");
    const texto = caixa.value.trim().slice(0, 2000);
    if (!texto || !db || !eu) return;
    try {
      if (modo === "chat") {
        if (texto.startsWith("/r ")) {
          const rol = R.rolar(texto.slice(3).trim());
          await log({ tipo: "rolagem_livre", expressao: rol.expressao, detalhe: R.detalhe(rol), total: rol.total });
        } else await log({ tipo: "chat", texto: texto.slice(0, 500) });
      } else {
        if (estado.fase !== "jogo") return aviso("A aventura ainda não começou.", true);
        if (!fichas[eu]) return aviso("Crie sua ficha antes de agir.", true);
        await gravar(`acoes/${eu}`, { rodada: estado.rodada, texto, t: Date.now() });
        await log({ tipo: "acao", quem: fichas[eu].nome, texto });
      }
      caixa.value = "";
    } catch (e) {
      aviso(e instanceof R.ErroRegra ? e.message : "Não consegui enviar: " + (e.message || e.code), true);
    }
  }

  async function passarVez() {
    if (!db || !eu || estado.fase !== "jogo" || !fichas[eu]) return;
    try {
      await gravar(`acoes/${eu}`, { rodada: estado.rodada, texto: "", passou: true, t: Date.now() });
      await log({ tipo: "passou", quem: fichas[eu].nome });
    } catch (e) { aviso("Não consegui passar a vez: " + (e.message || e.code), true); }
  }

  // ---------- pedido de rolagem ----------
  function mostrarPedido(d) {
    pedidoAtual = d.id;
    $("#rolagem-descricao").textContent = d.descricao;
    let resta = d.segundos || ROLAR_SEGUNDOS;
    $("#rolagem-tempo").textContent = resta;
    clearInterval(mostrarPedido.t);
    mostrarPedido.t = setInterval(() => {
      resta -= 1;
      $("#rolagem-tempo").textContent = Math.max(0, resta);
      if (resta <= 0) fecharPedido();
    }, 1000);
    if (!$("#dialogo-rolagem").open) $("#dialogo-rolagem").showModal();
    $("#rolagem-botao").focus();
  }
  function fecharPedido() {
    clearInterval(mostrarPedido.t);
    pedidoAtual = null;
    if ($("#dialogo-rolagem").open) $("#dialogo-rolagem").close();
  }

  // ---------- anfitrião: o mestre ----------
  let trabalho = null; // cópias de trabalho durante uma rodada
  const mesa = {
    get estado() { return estado; },
    get privado() { return privado; },
    get acoes() { return acoes; },
    get historico() { return historico; },
    orientacaoNova: null,
    capituloEncerrado: null,
    porId: {},
    personagens() { return trabalho.lista; },
    entidade(id) {
      const p = trabalho.lista.find((x) => x.id === id);
      if (p) return p.ficha;
      if (privado.criaturas[id]) return privado.criaturas[id];
      throw new R.ErroRegra(`id '${id}' não existe. Ids válidos: ${[...trabalho.lista.map((x) => x.id), ...Object.keys(privado.criaturas)].join(", ") || "nenhum"}`);
    },
    fichaDe(id) {
      const p = trabalho.lista.find((x) => x.id === id);
      if (!p) throw new R.ErroRegra(`'${id}' não é um personagem. Personagens: ${trabalho.lista.map((x) => x.id).join(", ")}`);
      return p.ficha;
    },
    async salvar(id) {
      const p = trabalho.lista.find((x) => x.id === id);
      if (p) await gravar(`fichas/${p.uid}`, p.ficha);
      else if (privado.criaturas[id]) { await mesa.salvarPrivado(); await mesa.publicarEstado(); }
    },
    async salvarPrivado() { await gravar(`data/users/${eu}/mestre`, privado); },
    async publicarEstado() {
      estado.criaturas = Object.values(privado.criaturas).map((c) => ({ id: c.id, nome: c.nome, estado: R.estadoVisivel(c), condicoes: c.condicoes || [], aliado: !!c.aliado }));
      await gravar("mesa/estado", { ...estado });
    },
    log,
    async pedirRolagem(id, descricao) {
      const p = trabalho.lista.find((x) => x.id === id);
      if (!p || !room || !online.has(p.uid)) return;
      const pid = Math.random().toString(36).slice(2, 10);
      await new Promise((resolver) => {
        const fim = setTimeout(() => { pendentes.delete(pid); resolver(); }, ROLAR_SEGUNDOS * 1000);
        pendentes.set(pid, { uid: p.uid, resolver: () => { clearTimeout(fim); pendentes.delete(pid); resolver(); } });
        room.emit("pedido", { id: pid, para: p.uid, descricao, segundos: ROLAR_SEGUNDOS }).catch(() => pendentes.get(pid)?.resolver());
      });
    },
    sample: (...a) => sample(...a),
    sampleJson: (...a) => sample.json(...a),
    get livro() { return livro; },
  };

  async function conduzir(abertura, recomeco = false) {
    if (rodando || !sample) return;
    rodando = true;
    controle = new AbortController();
    trabalho = { lista: personagens().map((p) => ({ ...p, ficha: structuredClone(sanearFicha(p.ficha)) })) };
    estado.ocupado = true;
    estado.erro = null;
    faixa("");
    desenhar();
    await mesa.publicarEstado().catch(() => {});
    let ultimoEnvio = 0;
    const emitir = (texto) => room?.emit("narrando", { texto: texto.length > 3500 ? "…" + texto.slice(-3500) : texto }).catch(() => {});
    try {
      const opcoes = {
        abertura, modelo: $("#m-modelo").value, signal: controle.signal,
        onText: ({ text }) => {
          mostrarNarracao(text);
          if (Date.now() - ultimoEnvio > 250) { ultimoEnvio = Date.now(); emitir(text); }
        },
      };
      let r;
      if (recomeco) {
        const s = await db.collection("log").orderBy("t", "asc").limit(1000).get();
        let eventos = s.docs.map((d) => d.data());
        // Se já houve um recomeço, ele conta a história até ali.
        const ultimo = eventos.findLastIndex((e) => e.recomeco);
        if (ultimo >= 0) eventos = eventos.slice(ultimo);
        r = await Mestre.recontar(mesa, eventos, opcoes);
      } else r = await Mestre.rodada(mesa, opcoes);
      await log({ tipo: "narracao", texto: r.narracao, ...(recomeco ? { recomeco: true } : {}) });
      const n = (historico.at(-1)?.n || 0) + 1;
      const item = { n, entrada: r.entrada, saida: r.saida };
      historico.push(item);
      await gravar(`data/users/${eu}/lists/conversa/${"r" + String(n).padStart(5, "0")}`, item);
      if (abertura || recomeco) estado.fase = "jogo";
      if (!recomeco && privado.abrirCapitulo) { privado.abrirCapitulo = null; await mesa.salvarPrivado().catch(() => {}); }
      if (mesa.capituloEncerrado) {
        const fim = mesa.capituloEncerrado;
        mesa.capituloEncerrado = null;
        await prepararProximoCapitulo(fim);
      }
      // O recomeço não gasta a rodada: ações já declaradas continuam valendo.
      if (!recomeco) {
        estado.rodada = (estado.rodada || 0) + 1;
        if (estado.combate && !abertura) estado.combate.rodada += 1;
      }
      mesa.orientacaoNova = null;
      if (r.truncated) estado.erro = "A narração foi cortada no meio. Se precisar, peça ao mestre para continuar.";
      await resumirSePreciso();
    } catch (e) {
      console.error("mestre:", e?.code, e?.message);
      const msg = {
        cancelled: "Você parou o mestre. As jogadas já feitas valem; clique em Resolver para tentar de novo.",
        rate_limited: "Limite de uso do seu plano do Claude. Espere um pouco e clique em Resolver.",
        refused: "O Claude não quis narrar esta rodada. Peça aos jogadores para reformular as ações.",
        not_granted: "Você não autorizou esta página a usar o Claude. Recarregue e permita para o mestre funcionar.",
        prompt_too_large: "A conversa ficou grande demais. Clique em Resolver de novo; o mestre resume o começo.",
      }[e?.code] || `O mestre falhou (${e?.code || e?.message || e}). Clique em Resolver para tentar de novo.`;
      estado.erro = msg;
      if (e?.code === "prompt_too_large") await resumirSePreciso(true).catch(() => {});
      await log({ tipo: "sistema", texto: "O mestre parou no meio da rodada. O anfitrião pode tentar de novo." }).catch(() => {});
    } finally {
      fimNarracao();
      room?.emit("fim", {}).catch(() => {});
      estado.ocupado = false;
      await mesa.publicarEstado().catch(() => {});
      rodando = false;
      controle = null;
      trabalho = null;
      desenhar();
      podarLog();
    }
  }

  async function resumirSePreciso(forcar = false) {
    if (!forcar && historico.length <= 14) return;
    const r = await Mestre.resumir(mesa, $("#m-modelo").value).catch(() => null);
    if (!r) return;
    const removidas = historico.splice(0, r.removidas);
    privado.resumo = r.resumo;
    await mesa.salvarPrivado();
    for (const h of removidas) await db.doc(`data/users/${eu}/lists/conversa/${"r" + String(h.n).padStart(5, "0")}`).delete().catch(() => {});
  }

  async function podarLog() {
    // O banco tem limite de documentos: guarda só os ~700 eventos mais recentes.
    try {
      const todos = await db.collection("log").orderBy("t", "asc").limit(1000).get();
      if (todos.size <= 700) return;
      for (const d of todos.docs.slice(0, todos.size - 700)) await db.doc(`log/${d.id}`).delete();
    } catch { /* tenta de novo na próxima rodada */ }
  }

  let relogioPrazo = null, destravado = false;
  function talvezResolverSozinho() {
    clearTimeout(relogioPrazo);
    // A aventura já começou com um clique do anfitrião (e o consentimento do Claude), então daqui em diante
    // o mestre segue sozinho, inclusive depois de recarregar a página.
    if (!souDono || !sample || rodando || estado.ocupado || estado.fase !== "jogo" || !$("#m-auto").checked) return;
    const presentes = Object.keys(fichas).filter((u) => online.has(u) || !room);
    const desta = presentes.filter((u) => acoes[u]?.rodada === estado.rodada);
    if (presentes.length && desta.length === presentes.length) return conduzir(false);
    // Prazo: conta da primeira ação de verdade (passar a vez não dispara o relógio).
    const prazo = +$("#m-prazo").value * 1000;
    const primeira = Math.min(...desta.filter((u) => !acoes[u].passou).map((u) => acoes[u].t || Date.now()));
    const ate = prazo && Number.isFinite(primeira) ? primeira + prazo : null;
    if (ate !== (estado.prazo_rodada === estado.rodada ? estado.prazo_ate : null)) {
      estado.prazo_ate = ate; estado.prazo_rodada = ate ? estado.rodada : null;
      gravar("mesa/estado", { ...estado }).catch(() => {});
    }
    const rodada = estado.rodada;
    if (ate) relogioPrazo = setTimeout(() => {
      if (rodando || estado.ocupado || estado.fase !== "jogo" || estado.rodada !== rodada || !$("#m-auto").checked) return;
      log({ tipo: "sistema", texto: "Acabou o prazo: o mestre segue com quem respondeu." }).catch(() => {});
      conduzir(false);
    }, Math.max(0, ate - Date.now()));
  }
  // Atualiza a contagem regressiva na barra de status.
  setInterval(() => { if (estado.prazo_ate && estado.prazo_rodada === estado.rodada && !estado.ocupado) desenharStatus(); }, 1000);

  // ---------- livro da aventura (anfitrião) ----------
  const livroCol = () => `data/users/${eu}/lists/livro`;

  function desenharLivro() {
    const sel = $("#m-capitulo");
    const atual = String(privado.capitulo ?? "");
    sel.replaceChildren(new Option(livro ? "(escolha)" : "(carregue o livro)", ""),
      ...(livro?.capitulos || []).map((c) => new Option(`${c.n === 99 ? "" : c.n + ". "}${c.titulo} (p. ${c.ini + 1}–${c.fim + 1})`, String(c.n))));
    sel.value = atual;
    $("#m-preparar").disabled = !livro || !sample || !sel.value || rodando;
    if (livro && !$("#m-livro-status").dataset.ocupado) $("#m-livro-status").textContent = `${livro.nome}: ${livro.total} páginas carregadas.` +
      (Number.isInteger(privado.pagina) ? ` O mestre está na página ${privado.pagina + 1}${privado.cena ? ` (${privado.cena})` : ""}.` : "");
  }

  async function carregarLivroSalvo() {
    try {
      const snap = await db.collection(livroCol()).get();
      const docs = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
      if (!docs.indice) return;
      const paginas = [];
      for (let b = 0; docs["b" + String(b).padStart(3, "0")]; b++) paginas.push(...docs["b" + String(b).padStart(3, "0")].paginas);
      livro = { nome: docs.indice.nome, total: paginas.length, capitulos: docs.indice.capitulos, indice: Livro.indice(paginas), paginas };
    } catch { livro = null; }
    desenharLivro();
  }

  $("#m-livro").addEventListener("change", async (e) => {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    const status = $("#m-livro-status");
    status.dataset.ocupado = "1";
    try {
      status.textContent = "Lendo o PDF…";
      const paginas = await Livro.extrair(new Uint8Array(await arquivo.arrayBuffer()), (i, n) => (status.textContent = `Lendo página ${i} de ${n}…`));
      if (paginas.join("").trim().length < 1000) throw new Error("o PDF não tem texto selecionável (é só imagem)");
      const capitulos = Livro.capitulos(paginas);
      const blocos = Math.ceil(paginas.length / 10);
      for (let b = 0; b < blocos; b++) {
        status.textContent = `Guardando o livro na sua área privada… ${b + 1}/${blocos}`;
        await gravar(`${livroCol()}/b${String(b).padStart(3, "0")}`, { paginas: paginas.slice(b * 10, b * 10 + 10) });
      }
      // Remove blocos de um livro anterior maior.
      for (let b = blocos; b < blocos + 50; b++) {
        const ref = db.doc(`${livroCol()}/b${String(b).padStart(3, "0")}`);
        if (!(await ref.get()).exists) break;
        await ref.delete();
      }
      const nome = arquivo.name.replace(/\.pdf$/i, "").slice(0, 100);
      await gravar(`${livroCol()}/indice`, { nome, total: paginas.length, capitulos });
      livro = { nome, total: paginas.length, capitulos, indice: Livro.indice(paginas), paginas };
      delete status.dataset.ocupado;
      desenharLivro();
      aviso(`Livro carregado: ${capitulos.length} partes encontradas.`);
    } catch (err) {
      delete status.dataset.ocupado;
      status.textContent = "Não consegui ler o livro: " + (err.message || err.code || err);
    } finally { e.target.value = ""; }
  });

  $("#m-capitulo").addEventListener("change", async (e) => {
    privado.capitulo = e.target.value === "" ? null : e.target.value;
    // O marcador de página do mestre vai para o começo do capítulo escolhido.
    const cap = livro?.capitulos.find((c) => String(c.n) === String(privado.capitulo));
    if (cap) { privado.pagina = cap.ini; privado.cena = cap.titulo; }
    desenharLivro();
    await mesa.salvarPrivado().catch(() => {});
  });

  $("#m-preparar").addEventListener("click", async () => {
    const cap = livro?.capitulos.find((c) => String(c.n) === String(privado.capitulo));
    if (!cap || !sample) return;
    const botao = $("#m-preparar");
    botao.disabled = true;
    botao.textContent = "Preparando… (pode levar um ou dois minutos)";
    try {
      const texto = livro.paginas.slice(cap.ini, cap.fim + 1).join("\n\n").slice(0, 200000);
      const r = await Mestre.prepararCapitulo(mesa, cap, texto, $("#m-modelo").value);
      if (typeof r?.cenario_publico !== "string" || typeof r?.orientacao_privada !== "string") throw new Error("resposta em formato inesperado");
      $("#m-cenario").value = r.cenario_publico.slice(0, 12000);
      $("#m-orientacao").value = r.orientacao_privada.slice(0, 20000);
      $("#m-cenario").dataset.editado = $("#m-orientacao").dataset.editado = "1";
      if (!$("#m-titulo").value) { $("#m-titulo").value = livro.nome; $("#m-titulo").dataset.editado = "1"; }
      aviso("Capítulo preparado. Revise e clique em Salvar preparação.");
    } catch (err) {
      aviso("Não consegui preparar o capítulo: " + (err.code || err.message || err), true);
    } finally {
      botao.textContent = "Preparar este capítulo com o Claude";
      desenharLivro();
    }
  });

  // Depois que o mestre encerra um capítulo, prepara o seguinte sem precisar do anfitrião.
  async function prepararProximoCapitulo(fim) {
    const cap = livro && Mestre.proximoCapitulo(mesa);
    if (!cap) return;
    estado.preparando = `o capítulo ${cap.n} (${cap.titulo})`;
    await mesa.publicarEstado().catch(() => {});
    desenhar();
    try {
      const texto = livro.paginas.slice(cap.ini, cap.fim + 1).join("\n\n").slice(0, 200000);
      const r = await Mestre.prepararCapitulo(mesa, cap, texto, $("#m-modelo").value, fim.cliffhanger);
      if (typeof r?.cenario_publico !== "string" || typeof r?.orientacao_privada !== "string") throw new Error("resposta em formato inesperado");
      privado.capitulo = String(cap.n);
      privado.pagina = cap.ini;
      privado.cena = cap.titulo;
      privado.orientacao = r.orientacao_privada.slice(0, 20000);
      privado.abrirCapitulo = `capítulo ${cap.n} (${cap.titulo})`;
      estado.cenario = r.cenario_publico.slice(0, 12000);
      await mesa.salvarPrivado();
      for (const id of ["m-cenario", "m-orientacao"]) delete document.getElementById(id).dataset.editado;
      await log({ tipo: "capitulo_inicio", n: cap.n, titulo: cap.titulo });
      aviso(`Capítulo ${cap.n} preparado. O mestre abre a primeira cena na próxima rodada.`);
    } catch (err) {
      privado.capitulo = String(cap.n);
      privado.pagina = cap.ini;
      await mesa.salvarPrivado().catch(() => {});
      estado.erro = `Não consegui preparar o capítulo ${cap.n} sozinho (${err.code || err.message || err}). Na aba Mestre, clique em "Preparar este capítulo com o Claude" e depois em Salvar preparação.`;
    } finally {
      estado.preparando = null;
    }
  }

  // ---------- narração ao vivo ----------
  // A narração chega aos pedaços; o texto aparece num ritmo contínuo, acelerando quando atrasa.
  let alvoNarracao = "", mostrado = 0, quadro = null;
  function mostrarNarracao(texto) {
    if (!narracaoAoVivo) {
      narracaoAoVivo = el2("div", "ev narracao ao-vivo");
      $("#vazio")?.remove();
      $("#feed").append(narracaoAoVivo);
      mostrado = 0;
    }
    if (!texto.startsWith(alvoNarracao.slice(0, mostrado))) mostrado = 0;
    alvoNarracao = texto;
    if (!quadro) quadro = requestAnimationFrame(passoNarracao);
  }
  function passoNarracao() {
    quadro = null;
    if (!narracaoAoVivo) return;
    const feed = $("#feed");
    const noFim = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
    const falta = alvoNarracao.length - mostrado;
    if (falta > 0) {
      mostrado += matchMedia("(prefers-reduced-motion: reduce)").matches ? falta : Math.max(1, Math.ceil(falta / 25));
      narracaoAoVivo.textContent = alvoNarracao.slice(0, mostrado);
      if (noFim) feed.scrollTop = feed.scrollHeight;
    }
    if (mostrado < alvoNarracao.length) quadro = requestAnimationFrame(passoNarracao);
  }
  function fimNarracao() { narracaoAoVivo?.remove(); narracaoAoVivo = null; alvoNarracao = ""; mostrado = 0; }

  // ---------- eventos da interface ----------
  document.querySelectorAll(".abas button").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.aba === "ficha") fichaAberta = null;
    trocarAba(b.dataset.aba);
  }));
  document.querySelectorAll(".abas-compositor button").forEach((b) => b.addEventListener("click", () => {
    modo = b.dataset.modo;
    document.querySelectorAll(".abas-compositor button").forEach((x) => x.classList.toggle("ativo", x === b));
    $("#texto").placeholder = modo === "acao" ? "O que seu personagem faz?" : "Fale com o grupo (o mestre não lê). /r 1d20+3 para rolar.";
    document.querySelector('label[for="texto"]').textContent = modo === "acao" ? "Sua ação nesta rodada" : "Mensagem para o grupo";
    desenhar();
  }));
  $("#enviar").addEventListener("click", enviarTexto);
  $("#passar").addEventListener("click", passarVez);
  try { $("#m-prazo").value = localStorage.getItem("mesa-prazo") ?? "120"; } catch { /* sem armazenamento local */ }
  $("#m-prazo").addEventListener("change", () => {
    try { localStorage.setItem("mesa-prazo", $("#m-prazo").value); } catch { /* ok */ }
    talvezResolverSozinho();
  });
  $("#texto").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviarTexto(); } });
  $("#rolagem-botao").addEventListener("click", () => {
    if (pedidoAtual) room?.emit("rolei", { id: pedidoAtual }).catch(() => {});
    fecharPedido();
  });
  $("#dialogo-rolagem").addEventListener("cancel", (e) => e.preventDefault());
  for (const id of ["m-titulo", "m-cenario", "m-orientacao"]) document.getElementById(id).addEventListener("input", (e) => (e.target.dataset.editado = "1"));
  $("#m-salvar").addEventListener("click", async () => {
    estado.titulo = $("#m-titulo").value.trim().slice(0, 100);
    estado.cenario = $("#m-cenario").value.slice(0, 12000);
    const nova = $("#m-orientacao").value.slice(0, 20000);
    if (nova !== privado.orientacao && estado.fase === "jogo") mesa.orientacaoNova = nova;
    privado.orientacao = nova;
    try {
      await mesa.salvarPrivado();
      await mesa.publicarEstado();
      for (const id of ["m-titulo", "m-cenario", "m-orientacao"]) delete document.getElementById(id).dataset.editado;
      aviso("Preparação salva.");
    } catch (e) { aviso("Não consegui salvar: " + (e.message || e.code), true); }
  });
  $("#m-comecar").addEventListener("click", () => {
    if (!Object.keys(fichas).length) return aviso("Ninguém tem ficha ainda.", true);
    conduzir.autorizado = true;
    conduzir(true);
  });
  $("#m-resolver").addEventListener("click", () => { conduzir.autorizado = true; conduzir(false); });
  $("#m-limpar-chat").addEventListener("click", async () => {
    const botao = $("#m-limpar-chat");
    botao.disabled = true;
    try {
      const todos = await db.collection("log").orderBy("t", "asc").limit(1000).get();
      let n = 0;
      for (const d of todos.docs) if (d.data().tipo === "chat") { await db.doc(`log/${d.id}`).delete(); n++; }
      aviso(n ? `${n} mensagens do chat apagadas.` : "O chat já estava vazio.");
    } catch (e) { aviso("Não consegui apagar o chat: " + (e.message || e.code), true); }
    botao.disabled = false;
  });
  $("#m-recontar").addEventListener("click", () => { conduzir.autorizado = true; conduzir(false, true); });
  $("#m-parar").addEventListener("click", () => controle?.abort());
  $("#m-auto").addEventListener("change", talvezResolverSozinho);
  window.addEventListener("beforeunload", (e) => { if (rodando) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- inicialização ----------
  async function iniciar() {
    fetch("dnd2024.json").then((r) => r.json()).then((d) => {
      srd = d;
      const pf = $("#painel-ficha");
      if (!pf.hidden && !pf.dataset.editando) desenharFicha();
    }).catch(() => aviso("Não consegui carregar as regras do SRD; a ficha fica no modo manual.", true));
    [db, room, user, sample] = await Promise.all(["db", "room", "user", "sample"].map((n) => claude.use(n)));
    if (!db) {
      $("#status").textContent = "Sem acesso aos dados da mesa.";
      faixa("Abra esta mesa pelo claude.ai, entrando na sua conta, para jogar.");
      return;
    }
    eu = user ? await user.id() : null;
    souDono = user ? !!(await user.isOwner()) : false;
    const pode = user ? await user.can("data.write") : null;
    possoEscrever = pode !== false;
    if (!eu) faixa("Entre na sua conta do Claude para criar uma ficha e jogar.");
    else if (!possoEscrever) faixa("Você pode assistir, mas não jogar: peça ao anfitrião para convidar você como Editor.");
    if (souDono && sample) {
      const lim = await sample.limits().catch(() => null);
      if (lim && !lim.tools) { sample = null; faixa("Este aplicativo do Claude não roda o mestre (faltam ferramentas). Abra a mesa no navegador, em claude.ai."); }
    } else if (souDono && !sample) faixa("O Claude não está disponível nesta visualização, então o mestre não pode rodar aqui.");

    const carregando = setTimeout(() => { if (!estado.titulo) $("#status").textContent = "Os dados da mesa ainda não chegaram…"; }, 10000);
    db.doc("mesa/estado").onSnapshot((s) => {
      clearTimeout(carregando);
      // Durante uma rodada, o anfitrião mantém o próprio estado (ele é quem escreve).
      if (!rodando) estado = s.exists ? structuredClone(s.data()) : { fase: "preparacao", rodada: 0 };
      // Se a página do anfitrião fechou no meio de uma narração, a mesa ficaria travada em "narrando".
      if (souDono && !rodando && estado.ocupado && !destravado) {
        destravado = true;
        estado.ocupado = false;
        gravar("mesa/estado", { ...estado }).catch(() => {});
      }
      destravado = true;
      desenhar();
      talvezResolverSozinho();
    }, (e) => faixa("Perdi a conexão com a mesa (" + e.code + "). Recarregue a página."));
    db.collection("fichas").onSnapshot((s) => {
      fichas = Object.fromEntries(s.docs.map((d) => [d.id, sanearFicha(d.data())]));
      resolverNomes(Object.keys(fichas));
      desenhar();
      talvezResolverSozinho();
    });
    db.collection("acoes").onSnapshot((s) => {
      acoes = Object.fromEntries(s.docs.map((d) => [d.id, d.data()]));
      desenhar();
      talvezResolverSozinho();
    });
    db.collection("log").orderBy("t", "desc").limit(300).onSnapshot((s) => {
      const docs = [...s.docs].reverse();
      // Some do feed o que foi apagado (dentro da janela que a consulta cobre).
      const ids = new Set(docs.filter((d) => !d.data().oculto).map((d) => d.id));
      const desde = docs.length ? docs[0].data().t || 0 : 0;
      for (const no of $("#feed").querySelectorAll(".ev[data-id]")) {
        if (!ids.has(no.dataset.id) && +no.dataset.t >= desde) { no.remove(); renderizados.delete(no.dataset.id); }
      }
      resolverNomes(docs.map((d) => d.data().por).filter(Boolean));
      adicionarEventos(docs);
      arquivarAntesDoRecomeco(docs);
    });
    if (souDono && eu) {
      const p = await db.doc(`data/users/${eu}/mestre`).get().catch(() => null);
      if (p?.exists) privado = { ...privado, ...structuredClone(p.data()) };
      privado.criaturas ||= {};
      const h = await db.collection(`data/users/${eu}/lists/conversa`).orderBy("n", "asc").get().catch(() => null);
      historico = h ? h.docs.map((d) => d.data()) : [];
      await carregarLivroSalvo();
      desenhar();
    }
    if (room) {
      room.presence({ uid: eu }).catch(() => {});
      room.onPeers(({ peers }) => {
        online = new Set(peers.filter((p) => p.kind === "viewer").map((p) => p.by || p.presence?.uid).filter(Boolean));
        resolverNomes([...online]);
        desenhar();
        talvezResolverSozinho();
      });
      room.on("pedido", (m) => { if (m.data?.para === eu) mostrarPedido(m.data); });
      room.on("rolei", (m) => {
        const p = pendentes.get(m.data?.id);
        if (p && (!m.by || m.by === p.uid)) p.resolver();
      });
      room.on("narrando", (m) => { if (!m.sameTab && typeof m.data?.texto === "string") mostrarNarracao(m.data.texto); });
      room.on("fim", (m) => { if (!m.sameTab) fimNarracao(); fecharPedido(); });
    }
    desenhar();
    trocarAba("ficha");
    $("#grupo-min").addEventListener("click", () => {
      const g = $("#grupo");
      const recolhido = g.classList.toggle("recolhido");
      $("#grupo-min").textContent = recolhido ? "abrir" : "recolher";
      $("#grupo-min").setAttribute("aria-expanded", String(!recolhido));
    });
  }

  async function resolverNomes(uids) {
    const faltam = [...new Set(uids)].filter((u) => u && !(u in nomes));
    if (!faltam.length || !user?.profiles) return;
    faltam.forEach((u) => (nomes[u] = ""));
    try {
      const ps = await user.profiles(faltam);
      for (const u of faltam) nomes[u] = ps?.[u]?.name || "";
      desenhar();
    } catch { /* nomes ficam como "Jogador" */ }
  }

  if (window.claude?.use) iniciar().catch((e) => { faixa("Erro ao abrir a mesa: " + (e.message || e)); });
  else {
    $("#status").textContent = "Abra esta página pelo claude.ai para jogar.";
  }
}
