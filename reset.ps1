# Riporta i dati di test allo stato iniziale.
#
#   .\backend-locale\reset.ps1            reset rapido: azzera ordini, avvisi,
#                                         assegnazioni e bozze (POST /api/reset
#                                         del backend) e ricarica i dati di test
#   .\backend-locale\reset.ps1 -Completo  cancella TUTTO il volume dei dati
#                                         (anche allegati e sessioni) e riparte
param([switch]$Completo)
. (Join-Path $PSScriptRoot 'comune.ps1')
Assert-Docker

# Lavora nella cartella dello script e, alla fine, riporta il terminale dov'era.
Push-Location $PSScriptRoot
try {

  if ($Completo) {
    docker compose down -v
    docker compose up -d --build
  } else {
    $env:FORCE = '1'
    docker compose up -d backend
    docker compose run --rm seed
    Remove-Item Env:FORCE
  }
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  if ($Completo) { docker compose logs --no-log-prefix seed }
  Write-Host ''
  Write-Host 'Dati di test ripristinati. Sul tablet: esci e rientra con TEC001 (o cancella i dati dell''app).'
} finally {
  Pop-Location
}
