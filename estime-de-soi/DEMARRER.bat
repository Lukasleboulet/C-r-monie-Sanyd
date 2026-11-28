@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js n'est pas installe : https://nodejs.org & pause & exit /b)
start "Eclat - serveur" cmd /k node server.js
where cloudflared >nul 2>nul && (
  echo Ouverture du tunnel Cloudflare : l'adresse https://xxxx.trycloudflare.com va s'afficher.
  echo Mettez-la dans BASE_URL du fichier .env puis relancez le serveur.
  cloudflared tunnel --url http://localhost:3000
) || (
  echo cloudflared absent : le site est accessible seulement sur http://localhost:3000
  pause
)
