// Editor da ficha de personagem (D&D 5.5). O servidor valida e recalcula tudo;
// aqui os valores derivados são mostrados enquanto o jogador digita.
"use strict";

const ATRIBUTOS = { for: "Força", des: "Destreza", con: "Constituição", int: "Inteligência", sab: "Sabedoria", car: "Carisma" };
const PERICIAS = {
  acrobacia: ["des", "Acrobacia"], adestrar_animais: ["sab", "Adestrar Animais"], arcanismo: ["int", "Arcanismo"],
  atletismo: ["for", "Atletismo"], atuacao: ["car", "Atuação"], enganacao: ["car", "Enganação"],
  furtividade: ["des", "Furtividade"], historia: ["int", "História"], intimidacao: ["car", "Intimidação"],
  intuicao: ["sab", "Intuição"], investigacao: ["int", "Investigação"], medicina: ["sab", "Medicina"],
  natureza: ["int", "Natureza"], percepcao: ["sab", "Percepção"], persuasao: ["car", "Persuasão"],
  prestidigitacao: ["des", "Prestidigitação"], religiao: ["int", "Religião"], sobrevivencia: ["sab", "Sobrevivência"],
};
const MOEDAS = { pc: "PC", pp: "PP", pe: "PE", po: "PO", pl: "PL" };

function fichaVazia(nome) {
  return {
    nome: nome || "", especie: "", classe: "", subclasse: "", nivel: 1, antecedente: "",
    atributos: { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 },
    pericias_proficientes: [], pericias_especialista: [], salvaguardas_proficientes: [],
    ca: 10, pv_max: 10, pv_atual: 10, pv_temp: 0, dado_de_vida: "d8", dados_de_vida_restantes: 1,
    deslocamento: "9 m", bonus_iniciativa_extra: 0, ataques: [],
    conjuracao: { atributo: null, espacos_max: Array(9).fill(0), espacos_usados: Array(9).fill(0), magias: "" },
    recursos: [], condicoes: [], exaustao: 0, inspiracao_heroica: false,
    salvaguardas_morte: { sucessos: 0, falhas: 0 },
    caracteristicas: "", proficiencias_e_idiomas: "", inventario: "",
    moedas: { pc: 0, pp: 0, pe: 0, po: 0, pl: 0 }, aparencia_e_personalidade: "", notas: "",
  };
}

const mod = (v) => Math.floor((v - 10) / 2);
const sinal = (n) => (n >= 0 ? "+" : "") + n;
const prof = (nivel) => 2 + Math.floor((nivel - 1) / 4);

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const f of filhos.flat()) if (f != null) e.append(f.nodeType ? f : document.createTextNode(String(f)));
  return e;
}

function campo(rotulo, nome, valor, tipo = "text", extra = {}) {
  const input = tipo === "textarea"
    ? el("textarea", { name: nome, rows: extra.rows || 3, ...extra }, valor ?? "")
    : el("input", { name: nome, type: tipo, value: valor ?? "", ...extra });
  return el("label", {}, rotulo, input);
}

function seletor(nome, opcoes, atual) {
  return el("select", { name: nome }, ...Object.entries(opcoes).map(([v, t]) => el("option", { value: v, selected: v === atual }, t)));
}

function caixa(nome, marcado, rotulo) {
  return el("label", { class: "check" }, el("input", { type: "checkbox", name: nome, checked: !!marcado }), rotulo);
}

const EditorFicha = {
  // ficha: objeto (ou null para nova); opcoes: {editavel, nomePadrao, aoSalvar}
  render(alvo, ficha, opcoes) {
    const f = structuredClone(ficha || fichaVazia(opcoes.nomePadrao));
    alvo.replaceChildren();
    const form = el("form", { class: "ficha", onsubmit: (e) => { e.preventDefault(); salvar(); } });
    const ro = !opcoes.editavel;

    // Criador automático com as regras do SRD 5.2
    let criador = null;
    if (opcoes.srd && !ro && typeof Criador !== "undefined") {
      criador = Criador.painel(f, opcoes.srd, (escolhas) => {
        const nova = Criador.aplicar(coletar(), escolhas, opcoes.srd);
        EditorFicha.render(alvo, nova, opcoes);
        alvo.querySelector("form")?.dispatchEvent(new Event("input", { bubbles: true }));
        opcoes.aoAplicar?.();
      });
      form.append(criador.elemento);
    }

    // Identidade
    form.append(el("fieldset", {}, el("legend", {}, "Personagem"),
      el("div", { class: "grade" },
        campo("Nome", "nome", f.nome, "text", { required: true, maxlength: 60 }),
        campo("Espécie", "especie", f.especie),
        campo("Classe", "classe", f.classe, "text", { placeholder: "Guerreiro" }),
        campo("Subclasse", "subclasse", f.subclasse),
        campo("Nível", "nivel", f.nivel, "number", { min: 1, max: 20 }),
        campo("Antecedente", "antecedente", f.antecedente),
      ),
      el("p", { class: "dica" }, "Bônus de proficiência: ", el("b", { id: "f-prof" }), " · Iniciativa: ", el("b", { id: "f-ini" }),
        " · Percepção passiva: ", el("b", { id: "f-pp" })),
    ));

    // Atributos e salvaguardas
    form.append(el("fieldset", {}, el("legend", {}, "Atributos e salvaguardas"),
      el("div", { class: "grade", style: "--cols:3" }, ...Object.entries(ATRIBUTOS).map(([a, nomeA]) =>
        el("div", { class: "atributo" },
          el("label", {}, nomeA, el("input", { type: "number", name: `atr_${a}`, value: f.atributos[a], min: 1, max: 30 })),
          el("div", { class: "mod", id: `mod_${a}` }),
          el("div", { class: "check", style: "justify-content:center" },
            el("input", { type: "checkbox", name: `salva_${a}`, checked: f.salvaguardas_proficientes.includes(a), title: "Proficiente na salvaguarda" }),
            el("span", { class: "dica" }, "salv. ", el("b", { id: `salva_val_${a}` }))),
        ))),
    ));

    // Perícias
    form.append(el("fieldset", {}, el("legend", {}, "Perícias"),
      el("p", { class: "dica" }, "1ª caixa: proficiente · 2ª: especialista"),
      ...Object.entries(PERICIAS).map(([p, [a, nomeP]]) => el("div", { class: "pericia" },
        el("input", { type: "checkbox", name: `per_${p}`, checked: f.pericias_proficientes.includes(p), title: "Proficiente" }),
        el("input", { type: "checkbox", name: `esp_${p}`, checked: f.pericias_especialista.includes(p), title: "Especialista" }),
        el("span", {}, `${nomeP} `, el("span", { class: "dica" }, `(${a})`)),
        el("span", { class: "bonus", id: `per_val_${p}` }))),
    ));

    // Combate
    form.append(el("fieldset", {}, el("legend", {}, "Combate"),
      el("div", { class: "grade", style: "--cols:3" },
        campo("CA", "ca", f.ca, "number", { min: 0, max: 40 }),
        campo("PV atuais", "pv_atual", f.pv_atual, "number", { min: 0 }),
        campo("PV máximos", "pv_max", f.pv_max, "number", { min: 1 }),
        campo("PV temporários", "pv_temp", f.pv_temp, "number", { min: 0 }),
        campo("Dado de vida", "dado_de_vida", f.dado_de_vida),
        campo("Dados restantes", "dados_de_vida_restantes", f.dados_de_vida_restantes, "number", { min: 0, max: 20 }),
        campo("Deslocamento", "deslocamento", f.deslocamento),
        campo("Bônus extra de iniciativa", "bonus_iniciativa_extra", f.bonus_iniciativa_extra, "number"),
        campo("Exaustão (0–6)", "exaustao", f.exaustao, "number", { min: 0, max: 6 }),
      ),
      caixa("inspiracao_heroica", f.inspiracao_heroica, "Inspiração Heroica"),
      campo("Condições (separadas por vírgula)", "condicoes", f.condicoes.join(", ")),
      el("p", { class: "dica" }, `Salvaguardas contra a morte: ${f.salvaguardas_morte.sucessos} sucessos, ${f.salvaguardas_morte.falhas} falhas`),
    ));

    // Ataques
    const listaAtaques = el("div");
    const linhaAtaque = (a = { nome: "", atributo: "for", proficiente: true, bonus_extra: 0, dano: "1d6", soma_atributo_no_dano: true, tipo_dano: "" }) => {
      const linha = el("div", { class: "tabela-linha ataque", style: "grid-template-columns: 2fr 1fr 1fr" },
        campo("Ataque", "a_nome", a.nome), el("label", {}, "Atributo", seletor("a_atributo", ATRIBUTOS, a.atributo)),
        campo("Dano", "a_dano", a.dano), campo("Bônus extra", "a_bonus", a.bonus_extra, "number"),
        campo("Tipo de dano", "a_tipo", a.tipo_dano),
        el("div", {}, caixa("a_prof", a.proficiente, "Proficiente"), caixa("a_soma", a.soma_atributo_no_dano, "Soma atributo no dano")),
        el("span", { class: "dica a-resumo" }),
        ro ? null : el("button", { type: "button", class: "secundario mini", onclick: () => { linha.remove(); atualizar(); } }, "remover"));
      listaAtaques.append(linha);
    };
    f.ataques.forEach(linhaAtaque);
    form.append(el("fieldset", {}, el("legend", {}, "Ataques"), listaAtaques,
      ro ? null : el("button", { type: "button", class: "secundario mini", onclick: () => { linhaAtaque(); atualizar(); } }, "+ ataque")));

    // Conjuração
    const c = f.conjuracao;
    form.append(el("fieldset", {}, el("legend", {}, "Conjuração"),
      el("label", {}, "Atributo de conjuração", seletor("c_atributo", { "": "(não conjura)", ...ATRIBUTOS }, c.atributo || "")),
      el("p", { class: "dica" }, "CD de magia: ", el("b", { id: "f-cd" }), " · Ataque mágico: ", el("b", { id: "f-atkm" })),
      el("div", { class: "grade", style: "--cols:9" }, ...c.espacos_max.map((v, i) => campo(`${i + 1}º`, `c_max_${i}`, v, "number", { min: 0, max: 9, title: `Espaços de ${i + 1}º nível` }))),
      el("div", { class: "grade", style: "--cols:9" }, ...c.espacos_usados.map((v, i) => campo("usados", `c_usado_${i}`, v, "number", { min: 0, max: 9 }))),
      campo("Magias conhecidas/preparadas", "c_magias", c.magias, "textarea", { rows: 3 }),
    ));

    // Recursos
    const listaRecursos = el("div");
    const linhaRecurso = (r = { nome: "", atual: 1, maximo: 1, recupera: "longo" }) => {
      const linha = el("div", { class: "tabela-linha recurso", style: "grid-template-columns: 2fr 1fr 1fr 1.4fr auto" },
        campo("Recurso", "r_nome", r.nome), campo("Atual", "r_atual", r.atual, "number", { min: 0 }),
        campo("Máx.", "r_max", r.maximo, "number", { min: 0 }),
        el("label", {}, "Recupera", seletor("r_recupera", { curto: "desc. curto", longo: "desc. longo", nenhum: "não" }, r.recupera)),
        ro ? el("span") : el("button", { type: "button", class: "secundario mini", onclick: () => linha.remove() }, "×"));
      listaRecursos.append(linha);
    };
    f.recursos.forEach(linhaRecurso);
    form.append(el("fieldset", {}, el("legend", {}, "Recursos limitados"),
      el("p", { class: "dica" }, "Ex.: Retomar o Fôlego, Fúria, Canalizar Divindade."), listaRecursos,
      ro ? null : el("button", { type: "button", class: "secundario mini", onclick: () => linhaRecurso() }, "+ recurso")));

    // Texto livre
    form.append(el("fieldset", {}, el("legend", {}, "Características, equipamento e história"),
      campo("Características de classe, espécie e talentos", "caracteristicas", f.caracteristicas, "textarea", { rows: 6 }),
      campo("Proficiências (armas, armaduras, ferramentas) e idiomas", "proficiencias_e_idiomas", f.proficiencias_e_idiomas, "textarea", { rows: 2 }),
      campo("Inventário (um item por linha)", "inventario", f.inventario, "textarea", { rows: 5 }),
      el("div", { class: "grade", style: "--cols:5" }, ...Object.entries(MOEDAS).map(([m, t]) => campo(t, `moeda_${m}`, f.moedas[m], "number", { min: 0 }))),
      campo("Aparência e personalidade", "aparencia_e_personalidade", f.aparencia_e_personalidade, "textarea", { rows: 3 }),
      campo("Notas", "notas", f.notas, "textarea", { rows: 2 }),
    ));

    if (!ro) {
      const arquivo = el("input", { type: "file", accept: "application/json", hidden: true, onchange: async () => {
        try {
          const dados = JSON.parse(await arquivo.files[0].text());
          EditorFicha.render(alvo, { ...fichaVazia(), ...dados }, opcoes);
        } catch { opcoes.aoErro?.("Arquivo de ficha inválido"); }
      } });
      form.append(el("div", { class: "barra-ficha" },
        el("button", { type: "submit" }, "Salvar ficha"),
        el("button", { type: "button", class: "secundario", onclick: () => {
          const blob = new Blob([JSON.stringify(coletar(), null, 2)], { type: "application/json" });
          el("a", { href: URL.createObjectURL(blob), download: `${coletar().nome || "ficha"}.json` }).click();
        } }, "Exportar"),
        el("button", { type: "button", class: "secundario", onclick: () => arquivo.click() }, "Importar"), arquivo));
    } else {
      form.querySelectorAll("input, select, textarea").forEach((x) => (x.disabled = true));
    }

    form.addEventListener("input", atualizar);
    form.elements.nivel?.addEventListener("change", () => criador?.redesenhar());
    alvo.append(form);
    atualizar();

    function num(nome, padrao = 0) {
      const v = parseInt(form.elements[nome]?.value, 10);
      return Number.isNaN(v) ? padrao : v;
    }

    function coletar() {
      const atributos = Object.fromEntries(Object.keys(ATRIBUTOS).map((a) => [a, num(`atr_${a}`, 10)]));
      return {
        nome: form.elements.nome.value.trim(), especie: form.elements.especie.value, classe: form.elements.classe.value,
        subclasse: form.elements.subclasse.value, nivel: num("nivel", 1), antecedente: form.elements.antecedente.value,
        atributos,
        pericias_proficientes: Object.keys(PERICIAS).filter((p) => form.elements[`per_${p}`].checked),
        pericias_especialista: Object.keys(PERICIAS).filter((p) => form.elements[`esp_${p}`].checked),
        salvaguardas_proficientes: Object.keys(ATRIBUTOS).filter((a) => form.elements[`salva_${a}`].checked),
        ca: num("ca", 10), pv_max: num("pv_max", 1), pv_atual: num("pv_atual"), pv_temp: num("pv_temp"),
        dado_de_vida: form.elements.dado_de_vida.value, dados_de_vida_restantes: num("dados_de_vida_restantes"),
        deslocamento: form.elements.deslocamento.value, bonus_iniciativa_extra: num("bonus_iniciativa_extra"),
        ataques: [...listaAtaques.children].map((l) => ({
          nome: l.querySelector("[name=a_nome]").value.trim(), atributo: l.querySelector("[name=a_atributo]").value,
          proficiente: l.querySelector("[name=a_prof]").checked, bonus_extra: parseInt(l.querySelector("[name=a_bonus]").value, 10) || 0,
          dano: l.querySelector("[name=a_dano]").value.trim(), soma_atributo_no_dano: l.querySelector("[name=a_soma]").checked,
          tipo_dano: l.querySelector("[name=a_tipo]").value.trim(),
        })).filter((a) => a.nome),
        conjuracao: {
          atributo: form.elements.c_atributo.value || null,
          espacos_max: [...Array(9).keys()].map((i) => num(`c_max_${i}`)),
          espacos_usados: [...Array(9).keys()].map((i) => num(`c_usado_${i}`)),
          magias: form.elements.c_magias.value,
        },
        recursos: [...listaRecursos.children].map((l) => ({
          nome: l.querySelector("[name=r_nome]").value.trim(), atual: parseInt(l.querySelector("[name=r_atual]").value, 10) || 0,
          maximo: parseInt(l.querySelector("[name=r_max]").value, 10) || 0, recupera: l.querySelector("[name=r_recupera]").value,
        })).filter((r) => r.nome),
        condicoes: form.elements.condicoes.value.split(",").map((s) => s.trim()).filter(Boolean),
        exaustao: num("exaustao"), inspiracao_heroica: form.elements.inspiracao_heroica.checked,
        salvaguardas_morte: f.salvaguardas_morte,
        caracteristicas: form.elements.caracteristicas.value, proficiencias_e_idiomas: form.elements.proficiencias_e_idiomas.value,
        inventario: form.elements.inventario.value,
        moedas: Object.fromEntries(Object.keys(MOEDAS).map((m) => [m, num(`moeda_${m}`)])),
        aparencia_e_personalidade: form.elements.aparencia_e_personalidade.value, notas: form.elements.notas.value,
        ...(f.criacao ? { criacao: f.criacao } : {}),
        ...(f.criacao_recursos ? { criacao_recursos: f.criacao_recursos } : {}),
      };
    }

    function atualizar() {
      const x = coletar();
      const p = prof(x.nivel);
      const m = (a) => mod(x.atributos[a]);
      document.getElementById("f-prof").textContent = sinal(p);
      document.getElementById("f-ini").textContent = sinal(m("des") + x.bonus_iniciativa_extra);
      const percep = m("sab") + (x.pericias_especialista.includes("percepcao") ? 2 * p : x.pericias_proficientes.includes("percepcao") ? p : 0);
      document.getElementById("f-pp").textContent = 10 + percep;
      for (const a of Object.keys(ATRIBUTOS)) {
        document.getElementById(`mod_${a}`).textContent = sinal(m(a));
        document.getElementById(`salva_val_${a}`).textContent = sinal(m(a) + (x.salvaguardas_proficientes.includes(a) ? p : 0));
      }
      for (const [per, [a]] of Object.entries(PERICIAS)) {
        const extra = x.pericias_especialista.includes(per) ? 2 * p : x.pericias_proficientes.includes(per) ? p : 0;
        document.getElementById(`per_val_${per}`).textContent = sinal(m(a) + extra);
      }
      [...listaAtaques.children].forEach((linha) => {
        const nomeAtr = linha.querySelector("[name=a_atributo]").value;
        const bonus = mod(x.atributos[nomeAtr]) + (linha.querySelector("[name=a_prof]").checked ? p : 0) + (parseInt(linha.querySelector("[name=a_bonus]").value, 10) || 0);
        const somaDano = linha.querySelector("[name=a_soma]").checked && mod(x.atributos[nomeAtr]) ? sinal(mod(x.atributos[nomeAtr])) : "";
        linha.querySelector(".a-resumo").textContent = `Acerto ${sinal(bonus)} · dano ${linha.querySelector("[name=a_dano]").value}${somaDano}`;
      });
      const ca = x.conjuracao.atributo;
      document.getElementById("f-cd").textContent = ca ? 8 + p + m(ca) : "—";
      document.getElementById("f-atkm").textContent = ca ? sinal(p + m(ca)) : "—";
    }

    function salvar() {
      const dados = coletar();
      if (!dados.nome) return opcoes.aoErro?.("Dê um nome ao personagem");
      opcoes.aoSalvar(dados);
    }
  },
};

window.EditorFicha = EditorFicha;
window.fichaVazia = fichaVazia;
