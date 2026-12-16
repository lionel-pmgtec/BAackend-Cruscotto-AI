# Verifica automatica del contratto API (login, liste del tablet, creazione di
# OdL e avvisi, regole di rifiuto, anagrafiche, vista cruscotto, assistente AI
# con un modello finto) sul backend
# LOCALE, con la collezione Postman in test/ eseguita da Newman (Docker).
#
# Riparte da dati puliti prima del test e li ripristina dopo, perche' il test
# crea oggetti e sposta un'assegnazione.
#
# Uso:  .\backend-locale\test-api.ps1
. (Join-Path $PSScriptRoot 'comune.ps1')
Assert-Docker

# Lavora nella cartella dello script e, alla fine, riporta il terminale dov'era.
Push-Location $PSScriptRoot
try {

  function Ripristina-Dati {
    $env:FORCE = '1'
    docker compose run --rm seed | Out-Null
    Remove-Item Env:FORCE
  }

  docker compose up -d backend
  # Passerella di prova con il modello AI finto: tutto il contratto (anche la
  # rotta dell'assistente) passa dalla stessa strada del tablet.
  docker compose --profile test up -d gateway-test
  Ripristina-Dati

  $cartella = (Resolve-Path 'test').Path
  docker run --rm --network wfm-locale_default `
    -v "${cartella}:/etc/newman" `
    postman/newman:6-alpine run wfm_api.postman_collection.json `
    --env-var baseUrl=http://gateway-test:4000 --reporters cli
  $esito = $LASTEXITCODE

  docker compose --profile test rm -sf gateway-test llm-finto | Out-Null
  Ripristina-Dati
  if ($esito -eq 0) {
    Write-Host 'Test API superati. Dati di test ripristinati.' -ForegroundColor Green
  } else {
    Write-Host 'Test API FALLITI (vedi sopra). Dati di test ripristinati.' -ForegroundColor Red
  }
  exit $esito
} finally {
  Pop-Location
}
