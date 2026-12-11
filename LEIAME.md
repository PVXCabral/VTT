# Mesa de D&D 5.5 com mestre IA

Uma mesa virtual no navegador para jogar D&D com os amigos, com fichas de
personagem e um mestre controlado por IA (Claude).

- **Fichas de D&D 5.5 (regras de 2024).** Cada jogador preenche a própria ficha:
  atributos, perícias, salvaguardas, CA, PV, ataques, conjuração, recursos,
  inventário. A mesa calcula modificadores, proficiência, bônus de ataque, CD
  de magia e percepção passiva.
- **O servidor rola os dados.** A IA nunca inventa um número: ela pede um teste,
  um ataque ou um dano, e o servidor rola com os valores da ficha, aplica o
  resultado (PV, condições, espaços de magia, moedas) e mostra a rolagem a todos.
  Quando o teste é do seu personagem, aparece um botão para você rolar.
- **Rodadas.** Cada um escreve a ação do personagem. Quando todos os presentes
  enviam, o mestre resolve tudo junto e narra (em combate, na ordem de iniciativa).
- **Segredos ficam com o mestre.** A orientação privada do anfitrião, as CDs e os
  PV dos inimigos não aparecem para os jogadores. Os inimigos aparecem como
  "ileso", "ferido", "gravemente ferido" ou "derrotado".
- **Aventuras publicadas.** O mestre pode pesquisar no texto do livro da
  aventura (blocos de estatística, NPCs, locais), sem carregar o livro inteiro
  em cada rodada.

## O que o sistema faz e o que fica com a IA

O servidor aplica as regras de **testes, ataques, críticos, dano, PV
temporários, inconsciência, salvaguardas contra a morte, dano massivo,
exaustão, espaços de magia, recursos, descansos curto e longo, iniciativa e
inventário**.

O sistema **não** conhece as classes, as magias nem os talentos. Eles ficam
escritos na ficha ("Características", "Magias") e a IA os lê e interpreta. Por
exemplo, ela gasta o espaço de magia pelo sistema, mas decide o efeito de
*Bola de Fogo* lendo a ficha e o que sabe das regras. Também não há mapa:
posição e distância são narrativas. A IA pode errar uma regra de classe como
um mestre humano erraria; o anfitrião pode corrigir PV e recursos editando a
ficha de qualquer jogador.

## Jeito mais fácil de abrir

1. Instale o [Python](https://www.python.org/downloads/) 3.11 ou mais novo. No
   Windows, marque "Add python.exe to PATH" na instalação.
2. Baixe este projeto: no GitHub, botão "Code" → "Download ZIP", e descompacte.
3. Dê dois cliques em **`iniciar.bat`** (Windows) ou **`iniciar.command`** (Mac).
   Na primeira vez, ele instala o que falta e pede sua chave da API do Claude
   (aperte só Enter para testar com o mestre simulado).
4. O navegador abre a mesa. A janela preta mostra a **chave do anfitrião**, que
   você usa para criar a mesa. Não feche essa janela enquanto jogam.

## Instalação manual

Requer Python 3.11 ou mais recente.

```bash
python -m venv .venv
```

```bash
source .venv/bin/activate
```

```bash
pip install -e '.[aventura]'
```

Acesso à API do Claude: entre com sua conta do Claude Console pelo navegador,

```bash
ant auth login
```

ou crie um arquivo `.env` na raiz com `ANTHROPIC_API_KEY=...` (o `.env` não vai
para o Git). Sem credenciais, a mesa abre com um **mestre simulado**, sem IA,
que serve para testar fichas e rolagens sem gastar nada.

Defina a chave do anfitrião (sem ela, uma nova é gerada e mostrada a cada
início). No `.env`, acrescente `MESA_CHAVE_ANFITRIAO=uma-senha-sua`. Depois:

```bash
mesa
```

Abra `http://127.0.0.1:8080`, crie a mesa com a chave do anfitrião e mande o
convite (botão "Copiar convite") para os amigos.

### Para seus amigos entrarem pela internet

O servidor escuta só no seu computador (`127.0.0.1`). Duas opções simples:

- **Cloudflare Tunnel**, sem conta: com o `cloudflared` instalado, rode
  `cloudflared tunnel --url http://127.0.0.1:8080` e envie o endereço
  `https://...trycloudflare.com` que ele mostrar.
- **Tailscale**: todos entram na mesma rede privada. Rode com `MESA_HOST=0.0.0.0`
  e use o endereço Tailscale do seu computador.

Quem tem o código da mesa entra como jogador, mas só quem tem a chave do
anfitrião cria mesas (e gasta com a API).

## Configuração (`.env` ou variáveis de ambiente)

| Variável | Padrão | O que faz |
|---|---|---|
| `MESA_CHAVE_ANFITRIAO` | gerada a cada início | Senha para criar mesas |
| `MESA_MODELO` | `claude-opus-5-5` | Modelo do mestre |
| `MESA_ESFORCO` | `medium` | Quanto o modelo pensa: `low`, `medium`, `high`, `xhigh`, `max` |
| `MESA_COMPACTAR_EM` | `60000` | Tamanho da conversa (tokens) em que a API resume o começo |
| `MESA_MESTRE` | `claude` se houver credenciais | `simulado` força o mestre sem IA |
| `MESA_HOST` / `MESA_PORTA` | `127.0.0.1` / `8080` | Endereço do servidor |
| `MESA_SEGUNDOS_ROLAR` | `60` | Tempo para o jogador clicar em "Rolar" antes do servidor rolar por ele |
| `MESA_DADOS` | `dados` | Onde as mesas são salvas |
| `MESA_AVENTURAS` | `adventures` | Onde ficam as aventuras preparadas |

## Custo

Cada rodada é uma conversa com o Claude: uma chamada para narrar e mais uma
para cada leva de ferramentas (testes, ataques). O painel do anfitrião mostra
os tokens e um custo estimado em dólares. Três coisas pesam:

- **Modelo.** Opus 5.5: US$ 4 por milhão de tokens de entrada e US$ 20 de saída.
  Sonnet 5.5 custa metade. Haiku 5.5 custa cerca de 40 vezes menos, mas narra e
  aplica regras com menos cuidado.
- **Cache de prompt** (ligado): o que já foi enviado em rodadas anteriores sai a
  US$ 0,20 por milhão no Opus, em vez de US$ 4. O cache dura 5 minutos;
  rodadas mais espaçadas que isso pagam a conversa inteira de novo.
- **`MESA_COMPACTAR_EM`**: quanto menor, mais cedo a API resume o começo da
  conversa e mais barata fica cada rodada, com menos detalhes exatos lembrados.
  O mínimo é 50.000.

Não medi o custo de uma sessão real. Jogue uma sessão curta e confira o painel
antes de marcar uma campanha longa.

## Preparar uma aventura publicada

```bash
python tools/prepare_adventure.py "caminho/do/livro.pdf" --somente-texto
```

Extrai o texto página por página para `adventures/<nome>/paginas/`. Só isso já
permite ao mestre pesquisar no livro (ferramenta `consultar_livro`). Não custa nada.

```bash
python tools/prepare_adventure.py "caminho/do/livro.pdf" --capitulos 2
```

Pede ao Claude, para cada capítulo indicado, um cenário público (sem spoilers)
e a orientação privada do mestre, em português. Sem `--capitulos`, faz todos.
Ao criar a mesa, use "Usar uma aventura preparada" e escolha o capítulo. Ao
mudar de capítulo, cole a orientação do próximo no painel do anfitrião.

Revise os resumos antes de jogar: são gerados por IA.

**Direitos autorais.** Livros comerciais de D&D são protegidos. O PDF, a pasta
`adventures/` e as mesas salvas (`dados/`) estão no `.gitignore`. Este
repositório é público: não versione esse material. O texto do livro é enviado
à API do Claude para gerar os resumos e nas consultas do mestre.

## Estrutura

- `mesa/ficha.py`: ficha de personagem e de criatura, valores derivados.
- `mesa/regras.py` e `mesa/dados.py`: regras e rolagens.
- `mesa/ferramentas.py`: as 16 ferramentas do mestre, com validação.
- `mesa/mestre.py`: conversa com o Claude (streaming, cache, compactação, fallback em recusas).
- `mesa/mestre_simulado.py`: mestre sem IA para testes.
- `mesa/sala.py`: estado da mesa e gravação em disco.
- `mesa/servidor.py`: FastAPI e WebSocket.
- `mesa/livro.py`: busca no texto da aventura.
- `static/`: a interface (HTML, CSS e JavaScript puros).
- `tools/prepare_adventure.py`: preparo de aventuras em PDF.

Testes: `pip install -e '.[dev]'` e depois `pytest`.

As primeiras versões deste repositório usavam o
[AnyWorld](https://github.com/iamarxs/AnyWorld) (MIT) como base. Ele foi
substituído por este motor; o histórico do Git guarda aquela versão.

## Versão em artefato do claude.ai e regras do SRD 5.2

A pasta `artefato/` é a versão da mesa que roda como página do claude.ai. A
ficha é montada pelas regras de 2024: espécie (com linhagem), antecedente,
classe, subclasse, atributos (conjunto padrão, compra de pontos ou livre),
melhorias e talentos, perícias, especializações, estilo de luta, maestria em
armas, invocações, metamagias, equipamento e magias calculam PV, CA,
iniciativa, salvaguardas, perícias, ataques, espaços de magia, recursos e as
características de cada nível.

Os dados vêm do [5etools](https://github.com/5etools-mirror-3/5etools-src)
(`tools/gerar_srd.py` gera `artefato/dnd2024.json`): todas as opções do Livro do
Jogador 2024 e as de Dragonlance (Kender, Cavaleiro de Solâmnia, Mago da Alta
Feitiçaria, Feitiçaria Lunar e os talentos de Solâmnia e da Alta Feitiçaria).
Como a mesa e este repositório são públicos, só as entradas do SRD 5.2 trazem o
texto das regras; as demais trazem apenas os dados mecânicos (nomes, níveis,
proficiências, opções de atributo, círculo e escola das magias).

Testes do motor de regras do artefato: `node artefato/testes/sistema.test.js`
(também `regras.test.js` e `mestre.test.js`).

This work includes material from the System Reference Document 5.2 ("SRD 5.2")
by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The
SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International
License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
