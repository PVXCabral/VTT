// O livro da aventura: extrai o texto do PDF no navegador do anfitrião, divide
// em capítulos e faz a busca que o mestre usa. O texto fica só na área privada
// do anfitrião; os jogadores nunca recebem o livro.
"use strict";

const Livro = (() => {
  const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";

  function carregarScript(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = () => falha(new Error("não consegui carregar o leitor de PDF"));
      document.head.append(s);
    });
  }

  async function pdfjs() {
    if (!globalThis.pdfjsLib) {
      await carregarScript(PDFJS + "pdf.min.js");
      // O worker roda na própria página (o quadro do artefato não abre workers de outro site).
      await carregarScript(PDFJS + "pdf.worker.min.js");
      globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
    }
    return globalThis.pdfjsLib;
  }

  // Junta os pedaços de texto de uma página em linhas, pela posição vertical.
  function textoDaPagina(conteudo) {
    const linhas = [];
    let atual = [], y = null;
    for (const item of conteudo.items) {
      if (!("str" in item)) continue;
      const yi = Math.round(item.transform[5]);
      if (y !== null && Math.abs(yi - y) > 2) { linhas.push(atual.join("")); atual = []; }
      atual.push(item.str);
      if (item.hasEOL) { linhas.push(atual.join("")); atual = []; y = null; continue; }
      y = yi;
    }
    if (atual.length) linhas.push(atual.join(""));
    return linhas.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  }

  async function extrair(dados, aoProgredir, lib) {
    const pdf = await (lib || (await pdfjs())).getDocument({ data: dados, isEvalSupported: false }).promise;
    const paginas = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const pagina = await pdf.getPage(i);
      paginas.push(textoDaPagina(await pagina.getTextContent()));
      pagina.cleanup();
      aoProgredir?.(i, pdf.numPages);
    }
    await pdf.destroy();
    return paginas;
  }

  // Capítulos pelas páginas que começam com "Chapter N:" (números crescentes);
  // apêndices encerram o último capítulo. Mesma regra de tools/prepare_adventure.py.
  function capitulos(paginas) {
    const inicios = [];
    let apendice = paginas.length;
    paginas.forEach((t, i) => {
      const primeira = (t.trim().split("\n")[0] || "").trim();
      const m = primeira.match(/^(?:Chapter|Cap[íi]tulo)\s+(\d+)\s*:\s*(.+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!inicios.length || n === inicios.at(-1).n + 1) inicios.push({ n, titulo: m[2].trim(), ini: i });
      } else if (inicios.length && /^(Appendix|Ap[êe]ndice)\b/i.test(primeira)) apendice = Math.min(apendice, i);
    });
    const lista = inicios.length && inicios[0].ini > 0 ? [{ n: 0, titulo: "Introdução e contexto", ini: 0, fim: inicios[0].ini - 1 }] : [];
    inicios.forEach((c, k) => lista.push({ ...c, fim: k + 1 < inicios.length ? inicios[k + 1].ini - 1 : apendice - 1 }));
    if (!inicios.length) lista.push({ n: 1, titulo: "Livro inteiro", ini: 0, fim: paginas.length - 1 });
    if (apendice < paginas.length) lista.push({ n: 99, titulo: "Apêndices (criaturas, itens)", ini: apendice, fim: paginas.length - 1, apendice: true });
    return lista;
  }

  const norm = (t) => String(t).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const palavras = (t) => norm(t).split(/[^a-z0-9]+/).filter((p) => p.length >= 3);

  function indice(paginas) {
    const contagens = paginas.map((t) => {
      const c = new Map();
      for (const p of palavras(t)) c.set(p, (c.get(p) || 0) + 1);
      return c;
    });
    const freq = new Map();
    for (const c of contagens) for (const p of c.keys()) freq.set(p, (freq.get(p) || 0) + 1);
    return { paginas, contagens, idf: (p) => Math.log(1 + paginas.length / (freq.get(p) || paginas.length)) };
  }

  // Até duas páginas que mais combinam com a consulta, com um trecho de cada.
  function buscar(ind, consulta, janela = 3500) {
    const termos = [...new Set(palavras(consulta))];
    if (!termos.length) return "Consulta vazia.";
    const pontos = [];
    // Pares de palavras vizinhas da consulta ("baaz draconian") valem mais juntos.
    const pares = termos.slice(1).map((t, k) => termos[k] + " " + t);
    ind.contagens.forEach((c, i) => {
      let nota = 0;
      // idf ao quadrado: palavras raras (nomes) pesam muito mais que "armor" ou "points".
      for (const t of termos) if (c.get(t)) nota += ind.idf(t) ** 2 * (1 + Math.log(c.get(t)));
      if (!nota) return;
      const plano = " " + palavras(ind.paginas[i]).join(" ") + " ";
      for (const par of pares) if (plano.includes(" " + par + " ")) nota *= 2;
      // Título no começo da página (blocos de estatística, locais): forte indício.
      const topo = palavras(ind.paginas[i].slice(0, 120)).join(" ");
      if (pares.some((par) => topo.includes(par)) || (termos.length === 1 && topo.includes(termos[0]))) nota *= 2;
      pontos.push([nota, i]);
    });
    if (!pontos.length) return `Nada encontrado no livro para "${consulta}".`;
    return pontos.sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, i]) => {
      const texto = ind.paginas[i];
      const alvo = norm(texto);
      const pos = Math.min(...termos.map((t) => alvo.indexOf(t)).filter((p) => p >= 0));
      const ini = Math.max(0, (Number.isFinite(pos) ? pos : 0) - 400);
      return `[página ${i + 1}]\n${texto.slice(ini, ini + janela)}`;
    }).join("\n\n---\n\n");
  }

  return { extrair, capitulos, indice, buscar, textoDaPagina };
})();

if (typeof module !== "undefined") module.exports = Livro;
