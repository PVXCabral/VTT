const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = { crypto: globalThis.crypto, console, structuredClone }; vm.createContext(ctx);
for (const f of ["regras.js", "criador.js"]) vm.runInContext(fs.readFileSync(require("path").join(__dirname, "..") + "/" + f, "utf8"), ctx);
vm.runInContext("this.C = Criador; this.R = Regras", ctx);
const { C, R } = ctx;
const D = JSON.parse(fs.readFileSync(require("path").join(__dirname, "..", "dnd2024.json"), "utf8"));
const vazia = (nivel) => ({ nome: "T", nivel, atributos: {}, pericias_proficientes: [], pericias_especialista: [], salvaguardas_proficientes: [], ca: 10, pv_max: 10, pv_atual: 10, pv_temp: 0,
  ataques: [], conjuracao: { atributo: null, espacos_max: Array(9).fill(0), espacos_usados: Array(9).fill(0), magias: "" }, recursos: [], condicoes: [], exaustao: 0, inventario: "", moedas: {}, caracteristicas: "" });
const base = { for: 15, des: 14, con: 13, int: 12, sab: 10, car: 8 };
function montar(classe, nivel, extra = {}) {
  const cls = D.classes.find((c) => c.nome === classe);
  const c = { ...C.padrao(null), especie: "Human", antecedente: "Soldier", classe, subclasse: cls.subclasses[0].nome, base: { ...base },
    bonus: { tipo: "2+1", mais2: "for", mais1: "con", tres: [] }, pericias_classe: cls.pericias_escolha.de.slice(0, cls.pericias_escolha.quantidade), ...extra };
  return C.aplicar(vazia(nivel), c, D);
}
// 1) nada quebra em nenhuma combinação
let combos = 0;
for (const cls of D.classes) for (let n = 1; n <= 20; n++) for (const esp of D.especies) for (const ant of D.antecedentes) {
  const c = { ...C.padrao(null), especie: esp.nome, antecedente: ant.nome, classe: cls.nome, subclasse: cls.subclasses[n % cls.subclasses.length].nome,
    base: { ...base }, bonus: { tipo: "2+1", mais2: ant.atributos[0], mais1: ant.atributos[1], tres: [] }, armas: ["Longsword", "Dagger"], armadura: n % 2 ? "Chain Mail" : "" };
  const f = C.aplicar(vazia(n), c, D);
  assert(f.pv_max > 0 && Number.isFinite(f.ca) && f.ataques.length === 3, `${cls.nome} ${n} ${esp.nome}`);
  assert(f.caracteristicas_lista.length > 0);
  for (const r of f.recursos) assert(Number.isFinite(r.maximo) && r.maximo > 0, `${cls.nome} ${n} recurso ${r.nome}=${r.maximo}`);
  const nomes = f.caracteristicas_lista.map((x) => x.nome + "|" + x.origem);
  assert.equal(new Set(nomes).size, nomes.length, `características repetidas: ${cls.nome} ${n}`);
  R.descricao(f); combos++;
}
console.log("combinações sem erro:", combos);
// 2) valores conhecidos das regras de 2024
const eq = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg);
let f = montar("Fighter", 1); assert.equal(f.pv_max, 10 + 2, "Guerreiro 1: d10 + CON (13+1 = 14, +2)");
f = montar("Wizard", 5); eq(f.conjuracao.espacos_max.slice(0, 3), [4, 3, 2], "Mago 5 espaços");
f = montar("Paladin", 1); eq(f.conjuracao.espacos_max.slice(0, 2), [2, 0], "Paladino 1 já conjura (2024)");
f = montar("Paladin", 5); eq(f.conjuracao.espacos_max.slice(0, 2), [4, 2], "Paladino 5");
f = montar("Ranger", 2); eq(f.conjuracao.espacos_max.slice(0, 1), [2], "Patrulheiro 2");
f = montar("Warlock", 5); eq(f.conjuracao.espacos_max.slice(0, 3), [0, 0, 2], "Bruxo 5: 2 espaços de 3º");
f = montar("Warlock", 1); eq(f.conjuracao.espacos_max.slice(0, 1), [1], "Bruxo 1: 1 espaço");
f = montar("Barbarian", 1); assert.equal(f.ca, 10 + 2 + 2, "Bárbaro: 10+DES+CON"); assert(f.recursos.find((r) => r.nome === "Fúria").maximo === 2);
f = montar("Monk", 2); assert(f.recursos.find((r) => r.nome === "Pontos de Foco").maximo === 2); assert.equal(f.ataques[0].dano, "1d6");
f = montar("Rogue", 5); assert(f.valores_da_classe.includes("Sneak Attack: 3d6"), f.valores_da_classe.join());
f = montar("Fighter", 2); assert(f.recursos.some((r) => r.nome === "Surto de Ação" && r.maximo === 1)); assert(f.recursos.some((r) => r.nome === "Retomar o Fôlego" && r.maximo === 2));
f = montar("Cleric", 2); assert(f.recursos.some((r) => r.nome === "Canalizar Divindade" && r.maximo === 2));
// contagens de escolhas
const ct = (cl, n) => C.contagens(D.classes.find((c) => c.nome === cl), n, D);
eq([ct("Rogue", 1).especialidades, ct("Rogue", 6).especialidades], [2, 4], "Ladino: Expertise 1 e 6");
eq([ct("Bard", 2).especialidades, ct("Bard", 9).especialidades], [2, 4], "Bardo: Expertise 2 e 9");
eq([ct("Sorcerer", 2).metamagias, ct("Sorcerer", 10).metamagias, ct("Sorcerer", 17).metamagias], [2, 4, 6], "Metamagia");
eq([ct("Warlock", 1).invocacoes, ct("Warlock", 2).invocacoes, ct("Warlock", 5).invocacoes], [1, 3, 5], "Invocações");
eq(ct("Fighter", 6).melhorias.map((m) => m.nivel), [4, 6], "Guerreiro: ASI 4 e 6");
eq(ct("Rogue", 10).melhorias.map((m) => m.nivel), [4, 8, 10], "Ladino: ASI 4, 8, 10");
eq(ct("Wizard", 20).melhorias.map((m) => [m.nivel, m.epico]), [[4, false], [8, false], [12, false], [16, false], [19, true]], "Dádiva épica no 19");
eq([ct("Fighter", 1).maestrias, ct("Barbarian", 4).maestrias], [3, 3], "Maestria em armas");
eq([ct("Wizard", 1).truques, ct("Wizard", 1).preparadas, ct("Wizard", 5).preparadas], [3, 4, 9], "Mago: truques e preparadas");
assert(ct("Fighter", 1).estilo && !ct("Paladin", 1).estilo && ct("Paladin", 2).estilo, "Estilo de luta");
// melhorias e talentos
f = montar("Fighter", 4, { melhorias: [{ tipo: "+2", a: "for" }] }); assert.equal(f.atributos.for, 19, "15+2 do antecedente+2 da melhoria");
f = montar("Fighter", 4, { melhorias: [{ tipo: "talento", talento: "Tough", a: "con" }] }); assert.equal(f.pv_max, montar("Fighter", 4).pv_max + 8, "Tough: +2 PV por nível");
f = montar("Fighter", 1, { estilo_de_luta: "Defense", armadura: "Chain Mail" }); assert.equal(f.ca, 17, "Cota de malha 16 + Defesa 1");
f = montar("Fighter", 1, { estilo_de_luta: "Archery", armas: ["Longbow"] }); assert.equal(f.ataques[1].bonus_extra, 2, "Arquearia +2");
f = montar("Fighter", 1, { especie: "Human", talento_extra: "Alert" }); assert.equal(f.bonus_iniciativa_extra, 2, "Alerta: +proficiência na iniciativa");
// espécies
f = montar("Fighter", 1, { especie: "Elf", linhagem: "Wood Elf", pericias_especie: ["percepcao"] }); assert.equal(f.deslocamento, "10,5 m"); assert(f.pericias_proficientes.includes("percepcao"));
f = montar("Fighter", 3, { especie: "Dwarf" }); assert.equal(f.pv_max, montar("Fighter", 3).pv_max + 3, "Robustez anã");
f = montar("Fighter", 1, { especie: "Goliath" }); assert.equal(f.deslocamento, "10,5 m", "Golias 35 pés");
// magias só da lista da classe e até o círculo permitido
f = montar("Wizard", 1, { magias: ["Fire Bolt", "Magic Missile", "Fireball", "Cure Wounds"] });
assert.equal(f.conjuracao.magias, "Truques: Fire Bolt\n1º círculo: Magic Missile");
// Dragonlance
assert(D.especies.some((e) => e.nome === "Kender") && D.antecedentes.some((b) => b.nome === "Knight of Solamnia"));
assert(D.classes.find((c) => c.nome === "Sorcerer").subclasses.some((s) => s.nome === "Lunar Sorcery"));
f = montar("Sorcerer", 3, { especie: "Kender", antecedente: "Mage of High Sorcery", subclasse: "Lunar Sorcery", bonus: { tipo: "1+1+1", tres: ["car", "con", "des"] } });
assert.equal(f.atributos.car, 9); assert(f.caracteristicas_lista.some((x) => x.nome === "Initiate of High Sorcery"));
console.log("valores das regras: ok");
// dados de vida acompanham o nível
let g = C.aplicar({ ...vazia(1), dados_de_vida_restantes: 1 }, { ...C.padrao(null), especie: "Human" }, D);
g.nivel = 3; g = C.aplicar(g, { ...C.padrao(g), classe: "Sorcerer" }, D); assert.equal(g.dados_de_vida_restantes, 3, "nível 3 → 3 dados");
g.dados_de_vida_restantes = 1; g.nivel = 5; g = C.aplicar(g, g.criacao, D); assert.equal(g.dados_de_vida_restantes, 3, "gastou 2, subiu 2 níveis");
console.log("dados de vida: ok");
// antecedente personalizado (2024): três atributos, talento de origem, duas perícias, ferramenta
let p = montar("Rogue", 1, { antecedente: C.PERSONALIZADO, bonus: { tipo: "2+1", mais2: "des", mais1: "int", tres: [] },
  personalizado: { nome: "Refugiado de Solace", atributos: ["des", "int", "sab"], pericias: ["furtividade", "sobrevivencia"], ferramenta: "Thieves' Tools", talento: "Lucky" },
  pericias_classe: ["acrobacia", "enganacao", "intuicao", "percepcao"] });
assert.equal(p.antecedente, "Refugiado de Solace (personalizado)");
assert.equal(p.atributos.des, 16); assert.equal(p.atributos.int, 13);
assert(p.pericias_proficientes.includes("furtividade") && p.pericias_proficientes.includes("sobrevivencia"));
assert(p.proficiencias_e_idiomas.includes("Thieves' Tools"));
assert(p.recursos.some((r) => r.nome === "Pontos de Sorte" && r.maximo === 2), "Lucky dá pontos de sorte");
assert(p.caracteristicas_lista.some((x) => x.nome === "Lucky"));
// bônus em atributo fora dos três escolhidos não vale
p = montar("Rogue", 1, { antecedente: C.PERSONALIZADO, bonus: { tipo: "2+1", mais2: "for", mais1: "des", tres: [] },
  personalizado: { nome: "", atributos: ["des", "int", "sab"], pericias: [], ferramenta: "", talento: "" } });
assert.equal(p.atributos.for, 15); assert.equal(p.atributos.des, 15);
assert.equal(p.antecedente, "Antecedente personalizado");
console.log("antecedente personalizado: ok");
// ---------- subclasses com escolhas ----------
const sub = (classe, subclasse, nivel, extra = {}) => montar(classe, nivel, { subclasse, ...extra });
const ctS = (classe, subclasse, n, c = {}) => C.contagens(D.classes.find((x) => x.nome === classe), n, D, { ...C.padrao(null), classe, subclasse, ...c });
// Eldritch Knight: conjura da lista do Mago com INT
let ek = ctS("Fighter", "Eldritch Knight", 3);
assert(ek.conjurador && ek.truques === 2 && ek.preparadas === 3 && ek.circulo === 1 && ek.lista_magias.includes("Shield") && !ek.lista_magias.includes("Cure Wounds"));
assert.equal(ctS("Fighter", "Eldritch Knight", 2).conjurador, false, "antes do nível 3 não conjura");
assert.equal(ctS("Fighter", "Eldritch Knight", 7).circulo, 2);
f = sub("Fighter", "Eldritch Knight", 3, { magias: ["Fire Bolt", "Shocking Grasp", "Shield", "Magic Missile", "Burning Hands"] });
assert.equal(f.conjuracao.atributo, "int"); eq(f.conjuracao.espacos_max.slice(0, 2), [2, 0]);
assert(f.conjuracao.magias.includes("Truques: Fire Bolt, Shocking Grasp") && f.conjuracao.magias.includes("1º círculo: Shield, Magic Missile, Burning Hands"));
// Arcane Trickster: Mage Hand sempre
f = sub("Rogue", "Arcane Trickster", 3, { magias: ["Minor Illusion", "Sleep"] });
assert(f.conjuracao.magias.includes("Sempre preparadas (Arcane Trickster): Mage Hand") && f.conjuracao.atributo === "int");
// Battle Master: manobras, dados de superioridade, Student of War
eq([3, 7, 10, 15].map((n) => ctS("Fighter", "Battle Master", n).manobras), [3, 5, 7, 9], "manobras");
f = sub("Fighter", "Battle Master", 3, { manobras: ["Riposte", "Parry", "Trip Attack"], pericias_sub: ["historia"], ferramenta_sub: "Smith's Tools" });
assert(f.recursos.some((r) => r.nome === "Dados de Superioridade (d8)" && r.maximo === 4 && r.recupera === "curto"));
assert(f.caracteristicas_lista.filter((x) => x.origem === "Manobra (Battle Master)").length === 3);
assert(f.pericias_proficientes.includes("historia") && f.proficiencias_e_idiomas.includes("Smith's Tools"));
f = sub("Fighter", "Battle Master", 10); assert(f.recursos.some((r) => r.nome === "Dados de Superioridade (d10)" && r.maximo === 5));
// Champion: segundo estilo de luta no 7
assert.equal(ctS("Fighter", "Champion", 7).estilos_extras, 1); assert.equal(ctS("Fighter", "Champion", 6).estilos_extras, 0);
f = sub("Fighter", "Champion", 7, { estilo_de_luta: "Archery", estilo_de_luta_2: "Defense", armadura: "Chain Mail" });
assert.equal(f.ca, 17, "Defense como estilo adicional vale");
// Psi Warrior e Soulknife: dados de energia
f = sub("Fighter", "Psi Warrior", 5); assert(f.recursos.some((r) => r.nome === "Dados de Energia Psiônica (d8)" && r.maximo === 6));
f = sub("Rogue", "Soulknife", 3); assert(f.recursos.some((r) => r.nome === "Dados de Energia Psiônica (d6)" && r.maximo === 4));
// Domínios, juramentos, patronos: magias sempre preparadas por nível
f = sub("Cleric", "Life Domain", 5); assert(f.conjuracao.magias.includes("Revivify") && f.conjuracao.magias.includes("Bless"));
f = sub("Cleric", "Life Domain", 3); assert(!f.conjuracao.magias.includes("Revivify"));
// Círculo da Terra: magias do tipo de terra escolhido
f = sub("Druid", "Circle of the Land", 5, { sub_escolhas: { terra: "Arid Land" } });
assert(f.conjuracao.magias.includes("Fireball") && f.conjuracao.magias.includes("Burning Hands") && !f.conjuracao.magias.includes("Sleet Storm"));
// College of Lore: 3 perícias no 3, Magical Discoveries no 6
eq([ctS("Bard", "College of Lore", 3).pericias_sub.quantidade, ctS("Bard", "College of Lore", 5).magias_escolha.length, ctS("Bard", "College of Lore", 6).magias_escolha[0].quantidade], [3, 0, 2]);
f = sub("Bard", "College of Lore", 6, { pericias_sub: ["arcanismo", "historia", "medicina"], magias_extra: [["Fireball", "Guiding Bolt"]] });
assert(f.conjuracao.magias.includes("Sempre preparadas (College of Lore): Fireball, Guiding Bolt"));
assert(["arcanismo", "historia", "medicina"].every((p) => f.pericias_proficientes.includes(p)));
// Evocador: magias de Evocação grátis no grimório
const ev = ctS("Wizard", "Evoker", 3).magias_escolha[0]; eq([ev.quantidade, ev.escola, ev.preparada], [2, "Evocação", false]);
assert(C.opcoesDeMagiaExtra(ev, D, 2).every((s) => s.escola === "Evocação" && s.nivel <= 2 && s.classes.includes("Wizard")));
f = sub("Wizard", "Evoker", 3, { magias_extra: [["Fire Bolt", "Shatter"]] }); assert(f.conjuracao.magias.includes("Grimório, grátis pela escola: Fire Bolt, Shatter"));
// Escolhas nomeadas
f = sub("Ranger", "Hunter", 7, { sub_escolhas: { presa: "Colossus Slayer", taticas: "Multiattack Defense" } });
assert(f.caracteristicas_lista.some((x) => x.nome === "Hunter's Prey: Colossus Slayer") && f.caracteristicas_lista.some((x) => x.nome === "Defensive Tactics: Multiattack Defense"));
// Feitiçaria Lunar: magias das três fases
f = sub("Sorcerer", "Lunar Sorcery", 3); assert(["Shield", "Ray of Sickness", "Color Spray"].every((m) => f.conjuracao.magias.includes(m)));
// Psi Warrior (não conjurador) lista as magias da subclasse
assert(sub("Monk", "Warrior of Shadow", 3).magias_lista.length > 0);
// toda subclasse em todo nível continua sem erro
for (const cls of D.classes) for (const s of cls.subclasses) for (let n = 1; n <= 20; n++) {
  const g2 = sub(cls.nome, s.nome, n, { sub_escolhas: { terra: "Polar Land" } });
  assert(g2.pv_max > 0 && Number.isFinite(g2.ca));
}
console.log("subclasses: ok");
// ---------- personagem aleatório ----------
assert(C.proficienteComArma(D.classes.find((x) => x.nome === "Rogue"), D.armas.find((w) => w.nome === "Rapier")), "Ladino é proficiente com rapieira (acuidade)");
assert(C.proficienteComArma(D.classes.find((x) => x.nome === "Monk"), D.armas.find((w) => w.nome === "Shortsword")), "Monge: espada curta (leve)");
assert(!C.proficienteComArma(D.classes.find((x) => x.nome === "Rogue"), D.armas.find((w) => w.nome === "Longsword")), "Ladino não usa espada longa");
let geradas = 0;
for (const cls of D.classes) for (let n = 1; n <= 20; n++) for (let k = 0; k < 15; k++) {
  const { escolhas: e, nome } = C.aleatoria(cls.nome, n, D);
  const fa = C.aplicar({ ...vazia(n), nome }, e, D);
  const cta = C.contagens(cls, n, D, e);
  const ctx2 = `${cls.nome} ${n} ${e.subclasse}`;
  assert(nome && fa.pv_max > 0 && fa.ca >= 10, ctx2);
  assert.equal(e.pericias_classe.length, cls.pericias_escolha.quantidade, ctx2 + " perícias");
  assert.equal(new Set(fa.pericias_proficientes).size, fa.pericias_proficientes.length);
  assert.equal(Object.values(e.base).sort((a, b) => b - a).join(), "15,14,13,12,10,8", ctx2 + " conjunto padrão");
  assert(Object.values(fa.atributos).every((v) => v <= 20 || cta.melhorias.some((m) => m.epico)), ctx2 + " atributo acima de 20");
  if (n >= 3) assert(e.subclasse, ctx2 + " sem subclasse");
  assert.equal(e.especialidades.length, cta.especialidades, ctx2 + " expertise");
  assert.equal(e.invocacoes.length, Math.min(cta.invocacoes, D.invocacoes.filter((x) => x.nivel_minimo <= n).length), ctx2 + " invocações");
  assert.equal(e.metamagias.length, cta.metamagias, ctx2);
  assert.equal(e.manobras.length, cta.manobras, ctx2 + " manobras");
  if (cta.estilo) assert(e.estilo_de_luta, ctx2 + " estilo");
  for (const es of cta.escolhas_sub) assert(e.sub_escolhas[es.id], ctx2 + " " + es.id);
  for (const w of e.armas) assert(C.proficienteComArma(cls, D.armas.find((x) => x.nome === w)), ctx2 + " arma sem proficiência " + w);
  assert(e.armas.length >= 1, ctx2 + " sem armas");
  if (e.armadura) {
    const a = D.armaduras.find((x) => x.nome === e.armadura);
    assert(cls.armaduras.join(" ").toLowerCase().includes({ leve: "light", média: "medium", pesada: "heavy" }[a.tipo]), ctx2 + " armadura sem proficiência");
    assert(fa.atributos.for >= a.forca_minima, ctx2 + " força mínima");
  }
  if (e.escudo) assert(cls.armaduras.includes("shield"), ctx2 + " escudo");
  if (cta.conjurador) {
    const t = e.magias.filter((m) => D.magias.find((s) => s.nome === m).nivel === 0).length;
    assert(t <= cta.truques && e.magias.length - t <= cta.preparadas, ctx2 + " magias acima do limite");
    assert(e.magias.every((m) => cta.lista_magias.includes(m)), ctx2 + " magia fora da lista");
    assert(e.magias.every((m) => D.magias.find((s) => s.nome === m).nivel <= cta.circulo), ctx2 + " círculo");
  } else assert.equal(e.magias.length, 0, ctx2);
  geradas++;
}
console.log("personagens aleatórios válidos:", geradas);
