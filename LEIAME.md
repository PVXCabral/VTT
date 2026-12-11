# VTT: mesa de RPG com mestre IA (Claude)

Uma mesa de RPG multiplayer no navegador: você e seus amigos escrevem o que os
personagens fazem, e uma IA mestra a aventura.

O projeto é uma cópia do [AnyWorld](https://github.com/iamarxs/AnyWorld)
(licença MIT, commit `821bdc0`), com duas adições:

- **Claude como mestre.** O AnyWorld original usava a API da OpenAI ou um modelo
  local (llama.cpp). Agora também usa a API do Claude (`provider: "anthropic"`).
- **Aventuras publicadas.** O script `tools/prepare_adventure.py` transforma um
  livro de aventura em PDF em resumos por capítulo, no formato que o lobby aceita.

O resto (lobby, rodadas, reconexão, histórico, túnel do Cloudflare, Docker) é o
AnyWorld sem mudanças. O [README.md](README.md) original, em inglês, explica
todas as funções; o [INSTALL.md](INSTALL.md) detalha a instalação.

## Como funciona uma partida

1. O anfitrião abre o jogo, informa a senha de anfitrião e escreve o **cenário**
   (os jogadores veem) e a **orientação privada** do mestre (só a IA vê).
2. Os amigos entram pelo link com a senha de jogador.
3. A cada rodada, todos escrevem a ação do seu personagem. Quando o último
   envia, a IA narra o resultado de todas as ações juntas.
4. Há um chat do grupo que a IA não lê.

**Uma limitação importante:** o AnyWorld é narrativo. Não há fichas, pontos de
vida, mapa nem rolagens de D&D visíveis. A IA decide os resultados com base na
história e, de vez em quando, numa rolagem secreta de chance. Uma aventura de
5e cheia de combates táticos vira uma versão narrativa dela. O motor de regras
de 5e discutido antes (dados, fichas e combate no servidor) ainda não existe
neste projeto.

## Instalação (Claude)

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

```bash
cp config.claude.example.yaml config.yaml
```

No `config.yaml`, defina `host_password` e `player_password` (precisam ser
diferentes). Depois, configure o acesso à API do Claude. A forma mais simples é
entrar com sua conta do Claude Console pelo navegador:

```bash
ant auth login
```

Ou coloque uma chave de API num arquivo `.env` na raiz do projeto, com a linha
`ANTHROPIC_API_KEY=...`. O `.env` já está no `.gitignore`.

Para iniciar:

```bash
python app.py
```

O jogo abre em `https://localhost:4141`. Para seus amigos entrarem de fora da
sua rede, use o túnel do Cloudflare descrito no [DOCKER.md](DOCKER.md), ou uma
VPN como o Tailscale.

## Custo e modelo

Cada rodada faz algumas chamadas à API: planejar rolagens, narrar e revisar se
nada secreto vazou. O padrão é o Claude Opus 5.5 (US$ 4 por milhão de tokens de
entrada, US$ 20 de saída). Três coisas reduzem o custo:

- **Cache de prompt.** O cenário e as rodadas anteriores se repetem em cada
  chamada e são cobrados a US$ 0,20 por milhão quando vêm do cache. Já está ligado.
- **`context_window_size`.** No `config.yaml`, vem em 32.768 tokens. O AnyWorld
  resume as rodadas antigas para caber nesse tamanho. Menor fica mais barato, mas
  a IA lembra menos detalhes exatos.
- **Modelo.** `claude-sonnet-5-5` custa metade. `claude-haiku-5-5` custa cerca de
  40 vezes menos, com narração mais simples. Basta trocar `model_name`.

Não medi o custo de uma sessão real. Jogue uma sessão curta e confira o valor
no painel de uso do Claude Console antes de marcar uma campanha longa.

## Preparar uma aventura publicada

Um livro de aventura tem cerca de 130 mil tokens. Não cabe nos campos do lobby
(20 mil caracteres de cenário, 5 mil de orientação privada) e custaria caro
reenviar a cada rodada. O script resume o livro **uma vez**, capítulo por capítulo:

```bash
python tools/prepare_adventure.py "caminho/do/livro.pdf"
```

Para cada capítulo, ele grava em `adventures/<nome-do-livro>/` um arquivo `.md`
com:

- o **cenário público** do início do capítulo, sem spoilers, para colar no campo
  de cenário;
- a **orientação privada**: cenas, NPCs, segredos e como o capítulo termina,
  dentro do limite de 5 mil caracteres, para colar no campo de orientação do mestre;
- um resumo, usado como contexto para preparar os capítulos seguintes.

Para só extrair o texto, sem gastar com a API:

```bash
python tools/prepare_adventure.py "caminho/do/livro.pdf" --somente-texto
```

Para refazer só alguns capítulos, use `--capitulos 3 4`.

Revise os resumos antes de jogar: são gerados por IA e podem errar ou omitir
detalhes. Ao terminar um capítulo, encerre a partida e comece uma nova com o
capítulo seguinte. O resumo do capítulo anterior pode ir no fim do cenário,
para a IA saber o que já aconteceu.

**Direitos autorais.** Livros comerciais de D&D são protegidos. O PDF e tudo em
`adventures/` estão no `.gitignore`. Este repositório é público, então não
versione esse material. O texto do livro é enviado à API do Claude para gerar os
resumos.

## O que mudou em relação ao AnyWorld

- `logic/llm/anthropic_provider.py`: adaptador para a API do Claude. Converte o
  formato de mensagens, pede a resposta em JSON com `output_config.format`, ativa
  o cache de prompt e o fallback automático caso o modelo recuse uma resposta.
- `logic/llm/provider.py`, `logic/llm_manager.py`, `logic/llm/compaction.py`:
  escolhem o adaptador quando `provider` é `anthropic` e tratam os erros do SDK
  do Claude como os da OpenAI.
- `core/config.py`, `logic/llm/response_schemas.py`, `logic/llm/prompts.py`:
  aceitam o novo provedor. Com o Claude, a narração segue o idioma do cenário.
- `config.claude.example.yaml`, `tools/prepare_adventure.py`, testes em
  `tests/test_anthropic_provider.py` e `tests/test_prepare_adventure.py`.
