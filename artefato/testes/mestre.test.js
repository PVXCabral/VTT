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
