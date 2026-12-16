# Parte comune degli script del backend locale (caricata con ". comune.ps1").
#
# Docker scrive l'avanzamento su stderr: con 'Stop' PowerShell 5.1 lo
# tratterebbe come un errore. Fa fede il codice di uscita ($LASTEXITCODE).
$ErrorActionPreference = 'Continue'

# Trova docker.exe anche in un terminale aperto PRIMA dell'installazione (o di
# un aggiornamento) di Docker Desktop, che ha ancora il vecchio PATH.
function Find-Docker {
  if (Get-Command docker -ErrorAction SilentlyContinue) { return $true }

  # 1) PATH aggiornato dal registro (come in un terminale nuovo).
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
              [Environment]::GetEnvironmentVariable('Path', 'User')
  if (Get-Command docker -ErrorAction SilentlyContinue) { return $true }

  # 2) Cartelle di installazione note di Docker Desktop.
  $cartelle = @(
    "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin",
    "$env:ProgramFiles\Docker\Docker\resources\bin"
  )
  foreach ($c in $cartelle) {
    if (Test-Path (Join-Path $c 'docker.exe')) {
      $env:Path = "$c;$env:Path"
      return $true
    }
  }
  return $false
}

# Interrompe lo script se Docker manca o se il motore non e' avviato.
function Assert-Docker {
  if (-not (Find-Docker)) {
    Write-Host 'Docker non trovato: installa Docker Desktop e riprova.' -ForegroundColor Red
    exit 1
  }
  docker version --format '{{.Server.Version}}' *> $null
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Docker Desktop non e'' avviato (o sta ancora partendo): aprilo, attendi "Engine running" e riprova.' -ForegroundColor Red
    exit 1
  }
}
