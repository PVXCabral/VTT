#!/usr/bin/env bash
# Abre a Mesa de D&D no Mac ou no Linux. No Mac, dê dois cliques neste arquivo.
cd "$(dirname "$0")" || exit 1

PY=""
for candidato in python3.13 python3.12 python3.11 python3; do
  if command -v "$candidato" >/dev/null 2>&1 \
     && "$candidato" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then
    PY="$candidato"; break
  fi
done
if [ -z "$PY" ]; then
  echo "Python 3.11 ou mais novo não encontrado. Instale em https://www.python.org/downloads/ e abra este arquivo de novo."
  read -r -p "Aperte Enter para fechar." _; exit 1
fi

if [ ! -x .venv/bin/python ]; then
  echo "Primeira vez: preparando a mesa. Isso leva um ou dois minutos..."
  "$PY" -m venv .venv || { read -r -p "Algo deu errado. Aperte Enter."; exit 1; }
fi
.venv/bin/python -m pip install -q --disable-pip-version-check -e ".[aventura]" \
  || { echo "Algo deu errado na instalação. Copie as mensagens acima e me envie."; read -r -p "Aperte Enter." _; exit 1; }

if [ ! -f .env ]; then
  echo
  echo "Cole sua chave da API do Claude e aperte Enter."
  echo "Sem chave, aperte só Enter: a mesa abre com o mestre simulado, sem IA."
  read -r -p "Chave: " CHAVE
  if [ -n "$CHAVE" ]; then printf 'ANTHROPIC_API_KEY=%s\n' "$CHAVE" > .env; else : > .env; fi
  chmod 600 .env
fi

( sleep 4; (open http://127.0.0.1:8080 || xdg-open http://127.0.0.1:8080) >/dev/null 2>&1 ) &
.venv/bin/mesa
