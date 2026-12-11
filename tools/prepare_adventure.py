"""Prepara uma aventura publicada (PDF) para o mestre IA da mesa.

Um livro de aventura inteiro (~130 mil tokens) custaria caro reenviar a cada
rodada. Este script faz duas coisas, uma vez:

1. Extrai o texto página por página para ``adventures/<nome>/paginas/``. O mestre
   IA pesquisa nessas páginas (ferramenta consultar_livro) quando precisa de um
   bloco de estatística, um NPC ou um local. Não custa nada.
2. Para cada capítulo, pede ao Claude um resumo em português: o cenário público
   (os jogadores leem) e a orientação privada do mestre. O anfitrião escolhe o
   capítulo ao criar a mesa.

Tudo fica em ``adventures/`` (ignorado pelo Git). Não publique esse material:
o livro é protegido por direitos autorais.

Uso:
    # Só extrai o texto (páginas e capítulos), sem chamar a API (grátis):
    python tools/prepare_adventure.py livro.pdf --somente-texto

    # Gera os resumos de todos os capítulos (custa alguns dólares de API):
    python tools/prepare_adventure.py livro.pdf

    # Só alguns capítulos:
    python tools/prepare_adventure.py livro.pdf --capitulos 2 3

Credenciais: ``ant auth login`` ou ``ANTHROPIC_API_KEY``.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

SCENARIO_LIMIT = 6_000
GUIDANCE_LIMIT = 8_000
DEFAULT_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"

_HEADING = re.compile(r"^\s*(Chapter|Cap[íi]tulo)\s+(\d+)\s*:\s*(.+)$", re.IGNORECASE)
_APPENDIX = re.compile(r"^\s*(Appendix|Ap[êe]ndice)\b", re.IGNORECASE)


@dataclass
class Chapter:
    number: int  # 0 = introdução/contexto antes do capítulo 1
    title: str
    first_page: int
    last_page: int  # inclusivo
    text: str


def read_pages(pdf_path: Path) -> list[str]:
    from pypdf import PdfReader

    reader = PdfReader(str(pdf_path))
    return [(page.extract_text() or "") for page in reader.pages]


def split_chapters(pages: list[str]) -> list[Chapter]:
    """Corta o livro nas páginas cujo título é "Chapter N: ...".

    Só aceita números crescentes, para ignorar páginas que apenas citam outro
    capítulo no topo. Apêndices encerram o último capítulo e não viram capítulo.
    """
    starts: list[tuple[int, int, str]] = []  # (página, número, título)
    appendix_page = len(pages)
    for index, text in enumerate(pages):
        first_line = text.strip().split("\n", 1)[0] if text.strip() else ""
        match = _HEADING.match(first_line)
        if match:
            number = int(match.group(2))
            if not starts or number == starts[-1][1] + 1:
                starts.append((index, number, match.group(3).strip()))
        elif starts and _APPENDIX.match(first_line):
            appendix_page = min(appendix_page, index)
    if not starts:
        raise SystemExit("Nenhum título 'Chapter N:' encontrado no PDF.")
    chapters = (
        [Chapter(0, "Introdução e contexto", 0, starts[0][0] - 1, "")] if starts[0][0] > 0 else []
    )
    for position, (page, number, title) in enumerate(starts):
        end = starts[position + 1][0] - 1 if position + 1 < len(starts) else appendix_page - 1
        chapters.append(Chapter(number, title, page, end, ""))
    for chapter in chapters:
        chapter.text = "\n\n".join(pages[chapter.first_page : chapter.last_page + 1])
    return chapters


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60] or "aventura"


SYSTEM_PROMPT = """\
Você prepara material para um mestre de D&D controlado por IA. Ele joga em uma \
plataforma que recebe, a cada capítulo, dois textos: um CENÁRIO PÚBLICO que os \
jogadores leem e uma ORIENTAÇÃO PRIVADA que só o mestre lê.

A plataforma tem fichas e regras de D&D 5.5: o mestre pede testes, cria \
inimigos e resolve combates com ferramentas, e pode pesquisar o texto do livro \
original (por nome de criatura, NPC ou local) quando precisar de detalhes.

Você recebe o texto de um capítulo de uma aventura publicada de D&D (em inglês) e \
escreve, em português do Brasil:

- cenario_publico: a situação inicial do capítulo como os personagens a \
vivenciam: onde estão, o que sabem, o que veem e o que está em jogo. Nada que \
estrague surpresas: sem segredos, traições, identidades ocultas nem o que \
acontece depois. Segunda pessoa do plural ("vocês"). Até {scenario} caracteres; \
prefira algo entre 1.500 e 3.000.
- orientacao_privada: o roteiro do mestre para o capítulo: objetivo do capítulo, \
cenas principais em ordem, NPCs importantes (nome, motivação, como agem), \
segredos e quando revelá-los, encontros (quais criaturas e quantas, com o \
nome exato da criatura no livro, para o mestre pesquisar as estatísticas), \
testes importantes com a CD, pistas, recompensas, e como o capítulo termina e \
leva ao próximo. Frases \
curtas, estilo lista. No máximo {guidance} caracteres, contando tudo: este \
limite é rígido.
- resumo_para_continuidade: 3 a 5 frases do que acontece no capítulo, para dar \
contexto ao preparar os capítulos seguintes.

Mantenha os nomes próprios do original. Não copie trechos longos do livro: \
resuma com suas palavras."""


def schema() -> dict:
    return {
        "type": "object",
        "properties": {
            "cenario_publico": {"type": "string"},
            "orientacao_privada": {"type": "string"},
            "resumo_para_continuidade": {"type": "string"},
        },
        "required": ["cenario_publico", "orientacao_privada", "resumo_para_continuidade"],
        "additionalProperties": False,
    }


def fit(text: str, limit: int) -> tuple[str, bool]:
    """Corta no último fim de frase ou de linha que caiba no limite."""
    text = text.strip()
    if len(text) <= limit:
        return text, False
    cut = text[:limit]
    boundary = max(cut.rfind("\n"), cut.rfind(". "))
    return (cut[: boundary + 1] if boundary > limit // 2 else cut).rstrip(), True


def summarize(client, model: str, chapter: Chapter, previous: list[str]) -> dict:
    context = "\n".join(f"- {line}" for line in previous) or "(este é o início do livro)"
    user = (
        f"Capítulos anteriores, resumidos:\n{context}\n\n"
        f"Capítulo {chapter.number}: {chapter.title}\n"
        f"<texto_do_capitulo>\n{chapter.text}\n</texto_do_capitulo>"
    )
    response = client.beta.messages.create(
        model=model,
        max_tokens=16_000,
        system=SYSTEM_PROMPT.format(scenario=SCENARIO_LIMIT, guidance=GUIDANCE_LIMIT),
        messages=[{"role": "user", "content": user}],
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": schema()}},
        betas=[FALLBACK_BETA],
        fallbacks="default",
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("o modelo recusou este capítulo")
    if response.stop_reason == "max_tokens":
        raise RuntimeError("resposta cortada por max_tokens")
    text = next(block.text for block in response.content if block.type == "text")
    data = json.loads(text)
    usage = response.usage
    print(
        f"  tokens: entrada {usage.input_tokens}, saída {usage.output_tokens}",
        file=sys.stderr,
    )
    return data


def write_chapter(out_dir: Path, chapter: Chapter, data: dict) -> Path:
    scenario, cut_s = fit(data["cenario_publico"], SCENARIO_LIMIT)
    guidance, cut_g = fit(data["orientacao_privada"], GUIDANCE_LIMIT)
    for cut, name in ((cut_s, "cenário"), (cut_g, "orientação")):
        if cut:
            print(f"  aviso: {name} passou do limite e foi cortado; revise o fim.", file=sys.stderr)
    path = out_dir / f"{chapter.number:02d}-{slug(chapter.title)}.md"
    path.write_text(
        f"# Capítulo {chapter.number}: {chapter.title}\n\n"
        f"Páginas {chapter.first_page + 1}–{chapter.last_page + 1} do PDF.\n\n"
        "## Cenário público\n\n"
        "Os jogadores veem este texto.\n\n"
        f"```text\n{scenario}\n```\n\n"
        "## Orientação privada do mestre\n\n"
        f"Só o mestre IA vê. {len(guidance)} de {GUIDANCE_LIMIT} caracteres.\n\n"
        f"```text\n{guidance}\n```\n\n"
        "## Resumo para continuidade\n\n"
        f"{data['resumo_para_continuidade'].strip()}\n",
        encoding="utf-8",
    )
    return path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--saida", type=Path, default=Path("adventures"))
    parser.add_argument("--capitulos", type=int, nargs="*", help="números dos capítulos")
    parser.add_argument("--modelo", default=DEFAULT_MODEL)
    parser.add_argument(
        "--somente-texto", action="store_true", help="só extrai o texto, sem usar a API"
    )
    args = parser.parse_args(argv)

    pages = read_pages(args.pdf)
    chapters = split_chapters(pages)
    out_dir = args.saida / slug(args.pdf.stem)
    (out_dir / "texto").mkdir(parents=True, exist_ok=True)
    (out_dir / "paginas").mkdir(parents=True, exist_ok=True)
    for number, text in enumerate(pages, start=1):
        (out_dir / "paginas" / f"{number:03d}.txt").write_text(text, encoding="utf-8")
    print(f"{len(pages)} páginas extraídas em {out_dir / 'paginas'}")
    for chapter in chapters:
        name = f"{chapter.number:02d}-{slug(chapter.title)}.txt"
        (out_dir / "texto" / name).write_text(chapter.text, encoding="utf-8")
        print(
            f"Capítulo {chapter.number}: {chapter.title} "
            f"(págs. {chapter.first_page + 1}–{chapter.last_page + 1}, "
            f"~{len(chapter.text) // 4:,} tokens)"
        )
    print(f"Texto extraído em {out_dir / 'texto'}")
    if args.somente_texto:
        return 0

    import anthropic

    client = anthropic.Anthropic()
    wanted = set(args.capitulos) if args.capitulos else None
    previous: list[str] = []
    summaries_file = out_dir / "resumos.json"
    saved = json.loads(summaries_file.read_text("utf-8")) if summaries_file.exists() else {}
    for chapter in chapters:
        key = str(chapter.number)
        if wanted is not None and chapter.number not in wanted:
            if key in saved:
                previous.append(saved[key])
            continue
        print(f"Resumindo capítulo {chapter.number}: {chapter.title}…", file=sys.stderr)
        data = summarize(client, args.modelo, chapter, previous)
        path = write_chapter(out_dir, chapter, data)
        saved[key] = data["resumo_para_continuidade"].strip()
        summaries_file.write_text(json.dumps(saved, ensure_ascii=False, indent=2), "utf-8")
        previous.append(saved[key])
        print(f"  {path}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
