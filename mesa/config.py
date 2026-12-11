"""Configuração por variáveis de ambiente (ou arquivo .env na raiz)."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ESFORCOS = ("low", "medium", "high", "xhigh", "max")


def _credenciais_do_claude() -> bool:
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return True
    # Perfil salvo por `ant auth login`.
    return (Path.home() / ".config" / "anthropic").is_dir()


@dataclass
class Config:
    modelo: str = "claude-opus-5-5"
    esforco: str = "medium"
    compactar_em: int = 60_000
    mestre: str = "claude"  # "claude" ou "simulado"
    host: str = "127.0.0.1"
    porta: int = 8080
    pasta_dados: Path = Path("dados")
    pasta_aventuras: Path = Path("adventures")
    chave_anfitriao: str = field(default_factory=lambda: secrets.token_urlsafe(9))
    chave_gerada: bool = True
    segundos_para_rolar: int = 60

    @classmethod
    def do_ambiente(cls) -> "Config":
        load_dotenv(Path(".env"), override=False)
        config = cls()
        config.modelo = os.environ.get("MESA_MODELO", config.modelo)
        config.esforco = os.environ.get("MESA_ESFORCO", config.esforco)
        if config.esforco not in ESFORCOS:
            raise SystemExit(f"MESA_ESFORCO deve ser um de: {', '.join(ESFORCOS)}")
        config.compactar_em = max(
            50_000, int(os.environ.get("MESA_COMPACTAR_EM", config.compactar_em))
        )
        config.host = os.environ.get("MESA_HOST", config.host)
        config.porta = int(os.environ.get("MESA_PORTA", config.porta))
        config.pasta_dados = Path(os.environ.get("MESA_DADOS", config.pasta_dados))
        config.pasta_aventuras = Path(os.environ.get("MESA_AVENTURAS", config.pasta_aventuras))
        config.segundos_para_rolar = int(os.environ.get("MESA_SEGUNDOS_ROLAR", 60))
        if os.environ.get("MESA_CHAVE_ANFITRIAO"):
            config.chave_anfitriao = os.environ["MESA_CHAVE_ANFITRIAO"]
            config.chave_gerada = False
        else:
            # Sem chave definida: gera uma vez e guarda, para não mudar a cada início.
            arquivo = config.pasta_dados / "chave_anfitriao.txt"
            if arquivo.exists() and arquivo.read_text(encoding="utf-8").strip():
                config.chave_anfitriao = arquivo.read_text(encoding="utf-8").strip()
            else:
                arquivo.parent.mkdir(parents=True, exist_ok=True)
                arquivo.write_text(config.chave_anfitriao, encoding="utf-8")
        escolhido = os.environ.get("MESA_MESTRE")
        if escolhido:
            if escolhido not in ("claude", "simulado"):
                raise SystemExit("MESA_MESTRE deve ser 'claude' ou 'simulado'")
            config.mestre = escolhido
        elif not _credenciais_do_claude():
            config.mestre = "simulado"
        return config
