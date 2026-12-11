// Cliente da mesa: entrada, WebSocket, feed de eventos, grupo, combate e rolagens.
"use strict";

const $ = (s) => document.querySelector(s);
let ws = null;
let estado = null;
let modo = "acao";
let narracaoAoVivo = null;
let pedidoAtual = null;
let fichaAberta = null; // id do personagem aberto na aba Ficha (null = o meu)
let aventuras = [];

// ---------- utilidades ----------

function aviso(texto, erro = false) {
  const a = $("#aviso");
  a.textContent = texto;
  a.className = "aviso visivel" + (erro ? " erro" : "");
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (a.className = "aviso"), 3500);
}

async function postar(url, corpo) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof dados.detail === "string" ? dados.detail : "Erro ao falar com o servidor");
  return dados;
}

function enviar(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  else aviso("Sem conexão com a mesa", true);
}

const chaveToken = (codigo) => `mesa:${codigo}`;

// ---------- tela inicial ----------

$("#form-entrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    const r = await postar("/api/entrar", { codigo: f.codigo.value.trim().toUpperCase(), nome: f.nome.value.trim() });
    abrirMesa(r.codigo, r.token);
  } catch (err) { $("#erro-inicio").textContent = err.message; }
});

$("#form-criar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    const r = await postar("/api/salas", {
      chave: f.chave.value, nome: f.nome.value.trim(), titulo: f.titulo.value.trim(),
      cenario: f.cenario.value, orientacao: f.orientacao.value, aventura: f.aventura.value || null,
    });
    abrirMesa(r.codigo, r.token);
  } catch (err) { $("#erro-inicio").textContent = err.message; }
});

$("#carregar-aventuras").addEventListener("click", async () => {
  const f = $("#form-criar").elements;
  try {
    aventuras = await postar("/api/aventuras", { chave: f.chave.value });
    if (!aventuras.length) return ($("#erro-inicio").textContent = "Nenhuma aventura preparada na pasta adventures/.");
    f.aventura.replaceChildren(new Option("(nenhuma)", ""), ...aventuras.map((a) => new Option(a.nome, a.nome)));
    $("#escolha-aventura").hidden = false;
    $("#erro-inicio").textContent = "";
  } catch (err) { $("#erro-inicio").textContent = err.message; }
});

$("#form-criar").elements.aventura.addEventListener("change", (e) => {
  const a = aventuras.find((x) => x.nome === e.target.value);
  const sel = $("#form-criar").elements.capitulo;
  sel.replaceChildren(new Option("(escolha)", ""), ...(a?.capitulos || []).map((c, i) => new Option(c.titulo, i)));
});

$("#form-criar").elements.capitulo.addEventListener("change", (e) => {
  const f = $("#form-criar").elements;
  const cap = aventuras.find((x) => x.nome === f.aventura.value)?.capitulos[e.target.value];
  if (!cap) return;
  f.cenario.value = cap.cenario;
  f.orientacao.value = cap.orientacao;
  if (!f.titulo.value) f.titulo.value = cap.titulo;
});

// ---------- conexão ----------

function abrirMesa(codigo, token) {
  localStorage.setItem(chaveToken(codigo), token);
  history.replaceState(null, "", `?mesa=${codigo}`);
  $("#inicio").hidden = true;
  $("#mesa").hidden = false;
  conectar(codigo, token);
}

function conectar(codigo, token) {
  const protocolo = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${protocolo}://${location.host}/ws?codigo=${encodeURIComponent(codigo)}&token=${encodeURIComponent(token)}`);
  ws.onmessage = (e) => receber(JSON.parse(e.data));
  ws.onclose = (e) => {
    if (e.code === 4403 || e.code === 4404) {
      localStorage.removeItem(chaveToken(codigo));
      $("#mesa").hidden = true;
      $("#inicio").hidden = false;
      $("#erro-inicio").textContent = "Mesa não encontrada ou acesso expirado. Entre de novo.";
      return;
    }
    $("#status").textContent = "Reconectando…";
    setTimeout(() => conectar(codigo, token), 2000);
  };
}

function receber(m) {
  switch (m.tipo) {
    case "estado": estado = m.estado; desenharTudo(); break;
    case "log": $("#feed").replaceChildren(); m.eventos.forEach(adicionarEvento); rolarFeed(); break;
    case "evento": adicionarEvento(m.evento); rolarFeed(); break;
    case "narracao_inicio": narracaoAoVivo = null; break;
    case "narracao_parcial":
      // Criado no primeiro trecho, para a narração ficar depois das rolagens que a precederam.
      if (!narracaoAoVivo) {
        narracaoAoVivo = Object.assign(document.createElement("div"), { className: "ev narracao ao-vivo" });
        $("#feed").append(narracaoAoVivo);
      }
      narracaoAoVivo.textContent += m.texto; rolarFeed(); break;
    case "narracao_fim":
      if (narracaoAoVivo) narracaoAoVivo.classList.remove("ao-vivo");
      narracaoAoVivo = null; break;
    case "pedido_rolagem": mostrarPedido(m); break;
    case "rolagem_fechada": if (pedidoAtual === m.id) fecharPedido(); break;
    case "aviso": aviso(m.texto); break;
    case "erro": aviso(m.texto, true); break;
  }
}

function rolarFeed() {
  const feed = $("#feed");
  feed.scrollTop = feed.scrollHeight;
}

// ---------- feed ----------

const dadosHtml = (lista, usado) => {
  let marcou = false;
  return lista.map((v) => {
    const descartado = lista.length > 1 && (v !== usado || marcou);
    if (!descartado) marcou = true;
    return el("span", { class: "dado" + (descartado ? " descartado" : "") }, v);
  });
};

function resultado(sucesso) {
  if (sucesso === true) return el("span", { class: "ok" }, "sucesso");
  if (sucesso === false) return el("span", { class: "nok" }, "falha");
  return null;
}

function adicionarEvento(ev) {
  const feed = $("#feed");
  let no;
  const mec = (...filhos) => el("div", { class: "ev mecanica" }, ...filhos);
  const motivo = ev.motivo ? el("span", { class: "motivo" }, `(${ev.motivo})`) : null;
  switch (ev.tipo) {
    case "narracao": no = el("div", { class: "ev narracao" }, ev.texto); break;
    case "acao": no = el("div", { class: "ev acao" }, el("span", { class: "quem" }, `${ev.quem}: `), ev.texto); break;
    case "chat": no = el("div", { class: "ev chat" }, el("span", { class: "quem" }, `${ev.quem}: `), ev.texto); break;
    case "sistema": no = el("div", { class: "ev sistema" }, ev.texto); break;
    case "rolagem": {
      const usado = ev.total - ev.bonus;
      no = mec(el("span", { class: "quem" }, ev.quem), ev.descricao, ...dadosHtml(ev.dados, usado),
        `${ev.bonus >= 0 ? "+" : ""}${ev.bonus} =`, el("span", { class: "total" }, ev.total),
        ev.cd != null ? `CD ${ev.cd}` : null, resultado(ev.sucesso), motivo);
      break;
    }
    case "ataque": {
      const usado = ev.total - ev.bonus;
      no = mec(el("span", { class: "quem" }, ev.quem), `${ev.ataque} → ${ev.alvo}`, ...dadosHtml(ev.dados, usado),
        `${ev.bonus >= 0 ? "+" : ""}${ev.bonus} =`, el("span", { class: "total" }, ev.total),
        ev.critico ? el("span", { class: "ok" }, "CRÍTICO") : ev.acertou ? el("span", { class: "ok" }, "acertou") : el("span", { class: "nok" }, "errou"),
        ev.acertou ? `${ev.dano} de dano (${ev.detalhe_dano})` : null, ev.efeito ? el("b", {}, ev.efeito) : null);
      break;
    }
    case "dano":
      no = mec(`Dano ${ev.tipo_dano || ""}`.trim() + ":", el("span", { class: "total" }, ev.total), `(${ev.detalhe})`,
        ev.alvos.map((a) => `${a.nome} −${a.dano}${a.efeito ? ` (${a.efeito})` : ""}`).join(" · "), motivo);
      break;
    case "cura":
      no = mec(el("span", { class: "quem" }, ev.quem), ev.temporarios ? "recebe PV temporários:" : "recupera",
        el("span", { class: "total ok" }, ev.valor), `(${ev.detalhe})`, ev.efeito || null, motivo);
      break;
    case "rolagem_livre":
      no = mec(el("span", { class: "quem" }, ev.quem), `rola ${ev.expressao}:`, ev.detalhe, "=", el("span", { class: "total" }, ev.total), motivo);
      break;
    case "morte":
      no = mec(el("span", { class: "quem" }, ev.quem), "salvaguarda contra a morte:", el("span", { class: "dado" }, ev.natural),
        el("b", {}, ev.efeito), `(${ev.sucessos} sucessos, ${ev.falhas} falhas)`);
      break;
    case "combate": no = mec(el("b", {}, "⚔ Combate! "), "Iniciativa: " + ev.ordem.map((p) => `${p.nome} ${p.iniciativa}`).join(", ")); break;
    case "fim_combate": no = el("div", { class: "ev sistema" }, "O combate terminou."); break;
    case "criaturas": no = el("div", { class: "ev sistema" }, `Entram em cena: ${ev.nomes.join(", ")}`); break;
    case "condicao": no = el("div", { class: "ev sistema" }, `${ev.quem} ${ev.texto}`); break;
    case "recurso": no = el("div", { class: "ev sistema" }, `${ev.quem} usa ${ev.texto}`); break;
    case "descanso": no = el("div", { class: "ev sistema" }, `Descanso ${ev.tipo}: ${ev.quem.join(", ")}`); break;
    case "diario": no = el("div", { class: "ev sistema" }, `📜 Diário: ${ev.texto}`); break;
    case "inventario": {
      const partes = [];
      if (ev.adicionou.length) partes.push(`recebe ${ev.adicionou.join(", ")}`);
      if (ev.removeu.length) partes.push(`perde ${ev.removeu.join(", ")}`);
      const moedas = Object.entries(ev.moedas).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k}`);
      if (moedas.length) partes.push(moedas.join(" "));
      no = el("div", { class: "ev sistema" }, `${ev.quem} ${partes.join("; ")}`);
      break;
    }
    default: return;
  }
  feed.append(no);
}

// ---------- painéis ----------

function desenharTudo() {
  $("#titulo").textContent = estado.titulo;
  $("#codigo").textContent = estado.codigo;
  document.title = `${estado.titulo} · Mesa de D&D`;
  const status = $("#status");
  status.classList.toggle("ocupado", estado.mestre_ocupado);
  if (estado.mestre_ocupado) status.textContent = "O mestre está narrando…";
  else if (estado.fase === "preparacao") status.textContent = "Preparação: criem as fichas. O anfitrião começa a aventura.";
  else {
    const faltam = estado.jogadores.filter((j) => j.personagem_id && estado.online.includes(j.id) && !j.enviou_acao).map((j) => j.nome);
    status.textContent = `Rodada ${estado.rodada}` + (faltam.length ? ` · aguardando: ${faltam.join(", ")}` : "");
  }
  if (estado.mestre_simulado) status.textContent += " · mestre simulado (sem IA)";
  $("#aba-anfitriao").hidden = !estado.anfitriao;
  desenharGrupo();
  desenharCombate();
  desenharDiario();
  desenharAnfitriao();
  const eu = estado.jogadores.find((j) => j.id === estado.eu);
  if (!eu?.personagem_id && !desenharTudo.avisouFicha) {
    desenharTudo.avisouFicha = true;
    trocarAba("ficha");
  }
  // Ficha aberta: redesenha com os valores do servidor (PV, espaços gastos pelo mestre),
  // a menos que o jogador esteja editando; nesse caso, só avisa.
  const painelFicha = $("#painel-ficha");
  if (!painelFicha.hidden) {
    if (!painelFicha.dataset.editando) desenharFicha();
    else if (!painelFicha.querySelector(".mudou")) {
      painelFicha.prepend(el("p", { class: "dica mudou" }, "A ficha mudou durante a rodada. ",
        el("button", { class: "secundario mini", onclick: () => desenharFicha() }, "recarregar"), " (descarta o que você não salvou)"));
    }
  }
  $("#enviar").disabled = modo === "acao" && (estado.fase !== "jogo" || !eu?.personagem_id);
}

function desenharGrupo() {
  const painel = $("#painel-grupo");
  painel.replaceChildren();
  for (const j of estado.jogadores) {
    const f = j.personagem_id ? estado.fichas[j.personagem_id] : null;
    const online = estado.online.includes(j.id);
    const tags = [
      el("span", { class: "tag" + (online ? " vivo" : "") }, online ? "online" : "offline"),
      j.anfitriao ? el("span", { class: "tag" }, "anfitrião") : null,
      estado.fase === "jogo" && j.enviou_acao ? el("span", { class: "tag feito" }, "ação enviada") : null,
    ];
    if (!f) {
      painel.append(el("div", { class: "pj" }, el("div", { class: "linha" }, el("span", {}, `${j.nome} (sem ficha)`), el("span", {}, ...tags))));
      continue;
    }
    const fracao = Math.max(0, Math.min(1, f.pv_atual / f.pv_max));
    painel.append(el("div", { class: "pj" },
      el("div", { class: "linha" }, el("span", { class: "nome" }, f.nome), el("span", {}, ...tags)),
      el("div", { class: "dica" }, `${f.especie} ${f.classe} ${f.nivel} · ${j.nome}`),
      el("div", { class: "pv" + (fracao <= 0.3 ? " baixo" : "") }, el("div", { style: `width:${fracao * 100}%` })),
      el("div", { class: "linha" },
        el("span", {}, `PV ${f.pv_atual}/${f.pv_max}${f.pv_temp ? ` (+${f.pv_temp})` : ""} · CA ${f.ca}`),
        el("button", { class: "secundario mini", onclick: () => { fichaAberta = j.personagem_id; trocarAba("ficha"); } }, "ficha")),
      f.condicoes.length || f.exaustao ? el("div", { class: "dica" }, [...f.condicoes, f.exaustao ? `exaustão ${f.exaustao}` : null].filter(Boolean).join(", ")) : null,
    ));
  }
}

function desenharFicha() {
  const painel = $("#painel-ficha");
  delete painel.dataset.editando;
  const eu = estado.jogadores.find((j) => j.id === estado.eu);
  const alvoId = fichaAberta || eu?.personagem_id;
  const ficha = alvoId ? estado.fichas[alvoId] : null;
  const minha = !fichaAberta || fichaAberta === eu?.personagem_id;
  const editavel = minha || estado.anfitriao;
  const topo = el("div", { class: "linha" },
    el("h3", {}, minha ? "Minha ficha" : `Ficha de ${ficha?.nome}`),
    !minha ? el("button", { class: "secundario mini", onclick: () => { fichaAberta = null; desenharFicha(); } }, "voltar à minha") : null);
  const corpo = el("div");
  painel.replaceChildren(topo, corpo);
  if (!ficha && !minha) return;
  if (!ficha) corpo.before(el("p", { class: "dica" }, "Preencha com os dados do seu personagem (do livro, do papel ou do D&D Beyond) e salve."));
  EditorFicha.render(corpo, ficha ? stripDerivados(ficha) : null, {
    editavel,
    nomePadrao: "",
    aoErro: (t) => aviso(t, true),
    aoSalvar: (dados) => {
      enviar({ tipo: "salvar_ficha", ficha: dados, personagem_id: minha ? null : alvoId });
      delete painel.dataset.editando;
    },
  });
  corpo.addEventListener("input", () => (painel.dataset.editando = "1"));
}

function stripDerivados(f) {
  const { derivados, ...resto } = f;
  void derivados;
  return resto;
}

function desenharCombate() {
  const painel = $("#painel-combate");
  painel.replaceChildren();
  if (estado.combate) {
    painel.append(el("h3", {}, `Combate · rodada ${estado.combate.rodada}`),
      el("ol", {}, ...estado.combate.ordem.map((p) => el("li", {}, `${p.nome} (${p.iniciativa})`))));
  } else {
    painel.append(el("p", { class: "dica" }, "Sem combate no momento."));
  }
  if (estado.criaturas.length) {
    painel.append(el("h3", {}, "Criaturas"), ...estado.criaturas.map((c) =>
      el("div", { class: "pj" }, el("div", { class: "linha" }, el("span", { class: "nome" }, c.nome), el("span", { class: "tag" }, c.aliado ? "aliado" : c.estado)),
        c.condicoes.length ? el("div", { class: "dica" }, c.condicoes.join(", ")) : null)));
  }
}

function desenharDiario() {
  const painel = $("#painel-diario");
  painel.replaceChildren(el("h3", {}, "Diário da campanha"));
  if (estado.cenario) painel.append(el("details", {}, el("summary", {}, "Cenário"), el("p", { style: "white-space:pre-wrap" }, estado.cenario)));
  painel.append(estado.diario.length ? el("ul", {}, ...estado.diario.map((t) => el("li", {}, t))) : el("p", { class: "dica" }, "O mestre anota aqui os fatos importantes."));
}

function desenharAnfitriao() {
  if (!estado.anfitriao) return;
  $("#btn-comecar").hidden = estado.fase !== "preparacao";
  $("#btn-resolver").hidden = estado.fase !== "jogo";
  $("#btn-repetir").hidden = !estado.pode_repetir;
  ["#btn-comecar", "#btn-resolver", "#btn-repetir"].forEach((s) => ($(s).disabled = estado.mestre_ocupado));
  const campo = $("#orientacao");
  if (document.activeElement !== campo && !campo.dataset.editado) campo.value = estado.orientacao || "";
  const u = estado.uso;
  if (u) {
    $("#uso").textContent = `${u.chamadas} chamadas · entrada ${u.entrada.toLocaleString()} · cache lido ${u.cache_leitura.toLocaleString()} · ` +
      `cache gravado ${u.cache_escrita.toLocaleString()} · saída ${u.saida.toLocaleString()} tokens · custo estimado US$ ${u.custo_usd.toFixed(2)}`;
  }
}

function trocarAba(nome) {
  document.querySelectorAll(".abas button").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === nome));
  document.querySelectorAll(".painel").forEach((p) => (p.hidden = p.id !== `painel-${nome}`));
  if (nome === "ficha") desenharFicha();
}

document.querySelectorAll(".abas button").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.aba === "ficha") fichaAberta = null;
  trocarAba(b.dataset.aba);
}));

// ---------- compositor ----------

document.querySelectorAll(".abas-compositor button").forEach((b) => b.addEventListener("click", () => {
  modo = b.dataset.modo;
  document.querySelectorAll(".abas-compositor button").forEach((x) => x.classList.toggle("ativo", x === b));
  $("#texto").placeholder = modo === "acao" ? "O que seu personagem faz?" : "Fale com o grupo (a IA não lê). /r 1d20+3 para rolar.";
  if (estado) desenharTudo();
}));

function enviarTexto() {
  const caixa = $("#texto");
  const texto = caixa.value.trim();
  if (!texto) return;
  if (modo === "chat") {
    if (texto.startsWith("/r ")) enviar({ tipo: "rolar", expressao: texto.slice(3).trim() });
    else enviar({ tipo: "chat", texto });
  } else {
    enviar({ tipo: "acao", texto });
  }
  caixa.value = "";
}

$("#enviar").addEventListener("click", enviarTexto);
$("#texto").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviarTexto(); }
});

$("#convite").addEventListener("click", async () => {
  const link = `${location.origin}/?mesa=${estado.codigo}`;
  try { await navigator.clipboard.writeText(link); aviso("Convite copiado: " + link); }
  catch { aviso(link); }
});

$("#btn-comecar").addEventListener("click", () => enviar({ tipo: "comecar" }));
$("#btn-resolver").addEventListener("click", () => enviar({ tipo: "resolver" }));
$("#btn-repetir").addEventListener("click", () => enviar({ tipo: "repetir" }));
$("#orientacao").addEventListener("input", (e) => (e.target.dataset.editado = "1"));
$("#btn-orientacao").addEventListener("click", () => {
  enviar({ tipo: "orientacao", texto: $("#orientacao").value });
  delete $("#orientacao").dataset.editado;
});

// ---------- pedido de rolagem ----------

function mostrarPedido(m) {
  pedidoAtual = m.id;
  $("#rolagem-descricao").textContent = m.descricao;
  let resta = m.segundos;
  $("#rolagem-tempo").textContent = resta;
  clearInterval(mostrarPedido.t);
  mostrarPedido.t = setInterval(() => { resta -= 1; $("#rolagem-tempo").textContent = Math.max(0, resta); }, 1000);
  $("#dialogo-rolagem").showModal();
  $("#rolagem-botao").focus();
}

function fecharPedido() {
  clearInterval(mostrarPedido.t);
  pedidoAtual = null;
  if ($("#dialogo-rolagem").open) $("#dialogo-rolagem").close();
}

$("#rolagem-botao").addEventListener("click", () => {
  if (pedidoAtual) enviar({ tipo: "responder_rolagem", id: pedidoAtual });
  fecharPedido();
});
$("#dialogo-rolagem").addEventListener("cancel", (e) => e.preventDefault());

// ---------- início ----------

(function iniciar() {
  const codigo = new URLSearchParams(location.search).get("mesa");
  if (!codigo) return;
  $("#form-entrar").elements.codigo.value = codigo;
  const token = localStorage.getItem(chaveToken(codigo.toUpperCase()));
  if (token) abrirMesa(codigo.toUpperCase(), token);
})();
