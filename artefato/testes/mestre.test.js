const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = { crypto: globalThis.crypto, console }; vm.createContext(ctx);
for (const f of ["regras.js", "mestre.js"]) vm.runInContext(fs.readFileSync(require("path").join(__dirname, "..") + "/" + f, "utf8"), ctx);
vm.runInContext("this.M = Mestre", ctx);
const M = ctx.M;
assert.deepEqual({ ...M.lerAtaque("Espada Curta +4 1d6+2 cortante") }, { nome: "Espada Curta", bonus: 4, dano: "1d6+2", tipo_dano: "cortante" });
assert.equal(M.lerAtaque("Mordida -1 2d4").bonus, -1);
const prof = (o, d = 1) => o && typeof o === "object" ? Math.max(d, ...Object.values(o).map((v) => prof(v, d + 1))) : d - 1;
for (const [nome, , props, req] of M.FERRAMENTAS) {
  const schema = { type: "object", properties: props, required: req };
  const p = prof(schema), tam = JSON.stringify(schema).length;
  assert(p <= 8, `${nome} profundidade ${p}`); assert(tam <= 4096, `${nome} ${tam} bytes`);
}
console.log("mestre.js ok;", M.FERRAMENTAS.length, "ferramentas");

// Livro: trecho da cena atual, ler_paginas, marcar_pagina; passar a vez.
(async () => {
  const paginas = ["Intro", "Chapter 1: Vogler\nRead aloud...", "Ambush page", "Next"];
  let salvo = 0;
  const m = {
    livro: { nome: "Livro", paginas, capitulos: [], indice: null }, privado: { pagina: 1 }, estado: { rodada: 3 },
    acoes: { a: { rodada: 3, texto: "Ataco" }, b: { rodada: 3, texto: "", passou: true } },
    personagens: () => [{ uid: "a", id: "p1", jogador: "A", ficha: { nome: "Tasslehoff" } }, { uid: "b", id: "p2", jogador: "B", ficha: { nome: "Kitiara" } },
      { uid: "c", id: "p3", jogador: "C", ficha: { nome: "Sturm" } }],
    entidade: () => null, salvarPrivado: async () => { salvo++; },
  };
  const t = M.trechoDoLivro(m);
  assert(t.includes("[página 2]") && t.includes("[página 3]") && !t.includes("[página 4]"), t);
  const ferr = Object.fromEntries(M.ferramentas(m, []).map((f) => [f.name, f]));
  assert((await ferr.ler_paginas.execute({ inicio: 3, quantas: 2 })).includes("[página 4]"));
  await ferr.marcar_pagina.execute({ pagina: 3, cena: "Emboscada" });
  assert.equal(m.privado.pagina, 2); assert.equal(salvo, 1);
  m.privado.resumo = "";
  const entrada = M.entradaRodada({ ...m, estado: { rodada: 3 }, privado: { criaturas: {} } }, false);
  assert(/Passaram a vez[^\n]*Kitiara/.test(entrada) && /Não responderam[^\n]*Sturm/.test(entrada) && entrada.includes("Tasslehoff"), entrada);
  console.log("livro e passar a vez: ok");
})().catch((e) => { console.error(e); process.exit(1); });

// Recontar: relato cronológico do registro da mesa.
{
  const rel = M.relatoDoLog([
    { tipo: "narracao", texto: "Chove em Vogler." }, { tipo: "acao", quem: "Tas", texto: "Pego a bolsa" },
    { tipo: "chat", texto: "brb" }, { tipo: "ataque", quem: "Tas", alvo: "Baaz", ataque: "Hoopak", acertou: true, dano: 5 },
    { tipo: "passou", quem: "Kit" },
  ]);
  assert(rel.includes("Chove em Vogler") && rel.includes("[Ação de Tas] Pego a bolsa") && !rel.includes("brb") && rel.includes("acerta, 5 de dano") && rel.includes("Kit passou"), rel);
  console.log("relato para recontar: ok");
}

// Fim de capítulo: registra o cliffhanger e aponta o próximo (pula apêndices).
(async () => {
  const logs = [];
  const m = {
    livro: { nome: "L", paginas: ["a", "b", "c", "d"], capitulos: [{ n: 1, titulo: "Um", ini: 0, fim: 1 }, { n: 2, titulo: "Dois", ini: 2, fim: 2 }, { n: 99, titulo: "Ap", ini: 3, fim: 3, apendice: true }] },
    privado: { capitulo: "1" }, estado: { rodada: 1 }, acoes: {}, personagens: () => [], entidade: () => null, log: async (e) => logs.push(e),
  };
  const f = Object.fromEntries(M.ferramentas(m, []).map((x) => [x.name, x]));
  const r = await f.encerrar_capitulo.execute({ cliffhanger: "E então, a sombra." });
  assert(r.proximo.includes("Capítulo 2"), r.proximo);
  assert.equal(m.capituloEncerrado.proximo, 2);
  assert.equal(logs[0].tipo, "capitulo"); assert.equal(logs[0].cliffhanger, "E então, a sombra.");
  m.privado.capitulo = "2"; assert.equal(M.proximoCapitulo(m), null);
  m.privado.abrirCapitulo = "capítulo 2 (Dois)";
  assert(M.entradaRodada(m, false).includes("Começa agora o capítulo 2 (Dois)"));
  console.log("fim de capítulo: ok");
})().catch((e) => { console.error(e); process.exit(1); });
