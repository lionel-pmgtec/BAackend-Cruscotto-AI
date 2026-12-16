# Ferma il backend WFM locale. I dati restano per la prossima volta.
# Uso:  .\backend-locale\ferma.ps1
. (Join-Path $PSScriptRoot 'comune.ps1')
Assert-Docker

# Lavora nella cartella dello script e, alla fine, riporta il terminale dov'era.
Push-Location $PSScriptRoot
try {
  docker compose down
} finally {
  Pop-Location
}
