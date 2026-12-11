@echo off
rem Abre a Mesa de D&D no Windows. De dois cliques neste arquivo.
chcp 65001 >nul
cd /d "%~dp0"

set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY goto sem_python

if not exist ".venv\Scripts\python.exe" (
  echo Primeira vez: preparando a mesa. Isso leva um ou dois minutos...
  %PY% -m venv .venv || goto erro
)
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -e ".[aventura]" || goto erro

if exist ".env" goto iniciar
echo.
echo Cole sua chave da API do Claude e aperte Enter.
echo Sem chave, aperte so Enter: a mesa abre com o mestre simulado, sem IA.
set "CHAVE="
set /p "CHAVE=Chave: "
if defined CHAVE goto grava_chave
type nul > ".env"
goto iniciar
:grava_chave
>".env" echo ANTHROPIC_API_KEY=%CHAVE%

:iniciar

start "" cmd /c "timeout /t 4 >nul & start http://127.0.0.1:8080"
".venv\Scripts\mesa.exe"
pause
exit /b

:sem_python
echo Python nao encontrado. Instale o Python 3.11 ou mais novo em https://www.python.org/downloads/
echo Na instalacao, marque a opcao "Add python.exe to PATH". Depois abra este arquivo de novo.
pause
exit /b

:erro
echo.
echo Algo deu errado na instalacao. Copie as mensagens acima e me envie.
pause
