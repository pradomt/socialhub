@echo off
REM Duplo clique para subir o SocialHub: banco local (porta 5434) e o site em http://localhost:3000
REM Feche as duas janelas que abrirem para parar.
cd /d "%~dp0"
start "SocialHub - banco" cmd /k npm run db:local
timeout /t 8 /nobreak >nul
start "SocialHub - site" cmd /k npm run dev
timeout /t 15 /nobreak >nul
start "" http://localhost:3000
