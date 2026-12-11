const fs = require("fs"); const vm = require("vm");
const ctx = { crypto: globalThis.crypto, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[2] || require("path").join(__dirname, "..", "regras.js"), "utf8") + "\nthis.Regras = Regras;", ctx);
const R = ctx.Regras; const assert = require("assert");
let r = R.rolar("2d6+3"); assert(r.total >= 5 && r.total <= 15 && r.modificador === 3);
assert.equal(R.rolar("1d8", true).dados[0][1].length, 2);
assert.equal(R.rolar("7").total, 7);
for (const ruim of ["", "d", "2d", "1d6+", "3x4", "500d6", "1d1"]) assert.throws(() => R.rolar(ruim));
const f = { nome: "Kit", nivel: 5, atributos: { for: 16, des: 14, con: 14, int: 10, sab: 12, car: 8 },
  pericias_proficientes: ["atletismo", "percepcao"], pericias_especialista: [], salvaguardas_proficientes: ["for", "con"],
  ca: 18, pv_max: 44, pv_atual: 44, pv_temp: 5, dado_de_vida: "d10", dados_de_vida_restantes: 5, exaustao: 0,
  ataques: [{ nome: "Espada Longa", atributo: "for", proficiente: true, bonus_extra: 0, dano: "1d8", soma_atributo_no_dano: true }],
  conjuracao: { atributo: null, espacos_max: [2,0,0,0,0,0,0,0,0], espacos_usados: Array(9).fill(0), magias: "" },
  recursos: [{ nome: "Retomar o Fôlego", atual: 1, maximo: 1, recupera: "curto" }], condicoes: [], moedas: {} };
assert.equal(R.bonusTeste(f, "pericia", "Atletismo"), 6);
assert.equal(R.bonusTeste(f, "salvaguarda", "Constituição"), 5);
assert.equal(R.bonusAtaque(f, f.ataques[0]), 6); assert.equal(R.danoAtaque(f, f.ataques[0]), "1d8+3");
assert.equal(R.nomeTeste("pericia", "percepção"), "Percepção");
assert.equal(R.aplicarDano(f, 3), "absorvido pelos PV temporários");
R.aplicarDano(f, 50); assert(f.pv_atual === 0 && f.condicoes.includes("inconsciente"));
assert.equal(R.aplicarDano(f, 1, true), "falha contra a morte (2/3)");
assert.equal(R.curar(f, 5), "recobrou a consciência");
assert.equal(R.aplicarDano(f, 49), "morto (dano massivo)");
R.usarRecurso(f, "espaco_1"); R.usarRecurso(f, "espaço 1"); assert.throws(() => R.usarRecurso(f, "espaco_1"));
R.usarRecurso(f, "retomar o fôlego"); assert.throws(() => R.usarRecurso(f, "Retomar o Folego"));
f.exaustao = 2; R.descansar(f, "longo"); assert(f.pv_atual === 44 && f.exaustao === 1 && f.conjuracao.espacos_usados[0] === 0 && f.recursos[0].atual === 1);
const c = { nome: "Baaz", ca: 10, pv_max: 500, pv_atual: 500, ataques: [{ nome: "Espada", bonus: 4, dano: "1d6+2" }] };
for (let i = 0; i < 40; i++) { const a = R.atacar(f, c, "espada"); assert.equal(a.total, a.natural + 4); }
assert.equal(R.estadoVisivel({ pv_atual: 5, pv_max: 20 }), "gravemente ferido");
assert(R.descricao(f).includes("Atletismo +6"));
console.log("regras.js ok");
