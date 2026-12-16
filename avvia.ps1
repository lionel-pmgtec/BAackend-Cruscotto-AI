# Avvia il backend WFM locale (Docker) e carica i dati di test la prima volta.
# Uso:  .\backend-locale\avvia.ps1
. (Join-Path $PSScriptRoot 'comune.ps1')
Assert-Docker

# Lavora nella cartella dello script e, alla fine, riporta il terminale dov'era.
Push-Location $PSScriptRoot
try {

  if (-not (Test-Path '.env')) {
    Copy-Item '.env.example' '.env'
    Write-Host 'Creato .env da .env.example (controlla BACKEND_DIR).'
  }

  docker compose up -d --build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  # Mostra l'esito del caricamento dei dati (il servizio seed termina da solo).
  docker compose logs --no-log-prefix seed

  $porta = (Get-Content '.env' | Where-Object { $_ -match '^PORTA=' }) -replace 'PORTA=', ''
  if (-not $porta) { $porta = '4100' }
  Write-Host ''
  Write-Host "Backend locale pronto: http://localhost:$porta  (login tablet: TEC001)"
  $chiave = (Get-Content '.env' | Where-Object { $_ -match '^GROQ_API_KEY=.+' })
  if ($chiave) {
    Write-Host 'Assistente AI: attivo (Groq).'
  } else {
    Write-Host 'Assistente AI: NON attivo (GROQ_API_KEY vuota in backend-locale\.env).' -ForegroundColor Yellow
  }
} finally {
  Pop-Location
}
