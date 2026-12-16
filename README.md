# Backend WFM locale (Docker)

Ambiente di sviluppo autonomo: il backend WFM gira in un container sul PC, con dati di
test coerenti con l'app, senza dipendere dal server dello sviluppatore backend e senza
toccare i suoi dati.

| | Backend locale (questo) | Backend dello sviluppatore |
|---|---|---|
| Dove gira | Docker sul tuo PC, porta **4100** | PC dello sviluppatore, porta 4000 |
| Dati | Volume Docker `wfm-locale_dati`, azzerabile | I suoi, non toccati |
| SAP | Spento (`SAP_URL` vuoto, `SAP_WRITE_MODE=off`) | Come lo configura lui |
| App | `--dart-define-from-file=env/locale.json` | nessuna opzione (o `env/sviluppatore.json`) |

L'app non contiene dati fittizi: i dati di test sono caricati **nel backend**, attraverso
le sue API pubbliche (SOAP `riceviPM` e `POST /api/assegnazioni/bulk`), come fa SAP.

---

## Requisiti

- Docker Desktop avviato (Compose v2).
- Una copia del repository del backend (`Backend-WFM-VIVA`). Il percorso si imposta in
  `.env` con `BACKEND_DIR` (default `../Backend-WFM-VIVA-dev/Backend-WFM-VIVA-dev`).

**Aggiornare il backend.** La copia locale può essere indietro rispetto a quella dello
sviluppatore. Per allinearla, scarica o clona l'ultima versione del suo repository,
punta `BACKEND_DIR` alla nuova cartella e riavvia con `.\backend-locale\avvia.ps1`
(ricostruisce l'immagine). Se dopo l'aggiornamento il test API fallisce, il contratto è
cambiato: è il momento di adeguare l'app o i dati di test.

---

## Avvio, arresto, reset

Tutti i comandi si lanciano dalla radice del progetto, in PowerShell.

| Comando | Cosa fa |
|---|---|
| `.\backend-locale\avvia.ps1` | Crea `.env` se manca, costruisce e avvia il backend, carica i dati di test **solo se il backend è vuoto** |
| `.\backend-locale\ferma.ps1` | Ferma il backend; i dati restano |
| `.\backend-locale\reset.ps1` | Reset rapido: `POST /api/reset` e ricarica dei dati di test (date di oggi) |
| `.\backend-locale\reset.ps1 -Completo` | Cancella tutto il volume (anche allegati, sessioni, bozze) e riparte da zero |
| `.\backend-locale\test-api.ps1` | Verifica il contratto API con Newman (39 controlli, assistente AI compreso con un modello finto), poi ripristina i dati |

Verifica rapida: <http://localhost:4100/api/health> deve mostrare `ordini: 6`,
`avvisi: 3`, `assegnazioni: 9`.

Dopo un reset, sul tablet esci e rientra con `TEC001` (oppure cancella i dati dell'app),
perché l'app tiene una copia locale offline degli ordini.

---

## Collegare l'app

**Un solo APK per tutto**, compilato normalmente (`flutter build apk`), senza opzioni.
All'avvio l'app sceglie il backend da sola:

1. **backend dello sviluppatore** (server di
   [`assets/backend_servers.json`](../assets/backend_servers.json)): se risponde, vince
   sempre. Il giorno della demo basta che lui avvii il suo backend e che il tablet sia
   sulla stessa rete Wi-Fi, come prima;
2. altrimenti il **backend locale** di questo PC (server di
   [`assets/backend_servers.locale.json`](../assets/backend_servers.locale.json)): basta
   `.\backend-locale\avvia.ps1` e il tablet sulla stessa rete Wi-Fi del PC.

**Indirizzo del PC.** Il tablet raggiunge il PC con il suo indirizzo IP sulla rete Wi-Fi
(oggi `192.168.1.87`), che è in `assets/backend_servers.locale.json`. Se lavori su
un'altra rete (ufficio, casa) aggiungi anche quell'indirizzo all'elenco (lo trovi con
`ipconfig`) e ricompila una volta: l'app prova tutti gli indirizzi. Conviene chiedere
un indirizzo fisso (prenotazione DHCP sul router) per non doverlo più cambiare. Se
Windows chiede di consentire Docker sulla rete, accetta.

**Cambio di backend sul tablet.** L'app tiene una copia offline degli ordini: quando
passi da un backend all'altro esci e rientra (o cancella i dati dell'app) per non
mescolare gli ordini dei due ambienti.

**Forzare il backend locale (emulatore, app Windows).** Per lavorare in locale anche
quando il backend dello sviluppatore è acceso:

```powershell
flutter run --dart-define-from-file=env/locale.json
```

Con `WFM_ENV=locale` l'app interroga **solo** i server locali e non ripiega mai sul PC
dello sviluppatore.

---

## Assistente AI

Il backend dello sviluppatore non ha ancora la rotta dell'assistente. In locale la
aggiunge una piccola **passerella** ([`assistente/server.mjs`](assistente/server.mjs))
che sta davanti al backend sulla porta 4100: risponde a `POST /api/v1/assistente/esito`
e inoltra tutto il resto al backend senza modificarlo. Il codice del backend non viene
toccato; quando lo sviluppatore avrà la sua rotta, il tablet userà quella (il suo
backend ha la precedenza).

**Attivarlo (una volta).**

1. Crea una chiave gratuita su <https://console.groq.com/keys> (account Groq).
2. Incollala in `backend-locale\.env`: `GROQ_API_KEY=gsk_...` (il file non va nel
   repository: la chiave resta sul tuo PC).
3. `.\backend-locale\avvia.ps1`: deve scrivere `Assistente AI: attivo (Groq)`.

Senza chiave la rotta risponde 501 e l'app mostra "Assistente non ancora attivo sul
server": si compila a mano, come previsto.

**Cosa fa la rotta.**

- Verifica la sessione del tablet con lo stesso token del backend (401 senza login).
- Legge dal backend i cataloghi **cause, soluzioni e materiali** e li passa al modello
  (`openai/gpt-oss-120b` su Groq, modificabile con `ASSISTENTE_MODELLO`).
- Controlla la risposta **nel codice**: esito tra SUCCESS/POSTPONED/FAILED, codici solo
  se esistono nei cataloghi, numeri validi (ore tra 0 e 24, lettura non negativa).
  Quello che non torna viene tolto e segnato tra gli `incerti`. L'app rifà gli stessi
  controlli.
- Nei log scrive esito, durata e campi incerti, **non** il testo dettato
  (`ASSISTENTE_LOG=testo` per vederlo durante una diagnosi):
  `docker compose -f backend-locale\docker-compose.yml logs -f gateway`.

**Provarlo sul tablet.** Apri un OdL con `TEC001` → Esito → assistente, detta ad
esempio:

| Frase | Bozza attesa |
|---|---|
| "Ho sostituito il contatore guasto, lettura 1250, messo un contatore DN15 e due guarnizioni, un'ora di lavoro" | Esito SUCCESS, causa e soluzione dal catalogo, lettura 1250, materiali del catalogo, 1 ora |
| "Cliente assente, ripasso domani" | Esito POSTPONED, nessun materiale |
| "Non eseguito, pozzetto allagato" | Esito FAILED |
| "Usato il materiale XYZ123" (inesistente) | Materiale scartato e segnalato, mai proposto |

Poi controlla che i campi incerti siano evidenziati, che "Applica al modulo" li
riporti nel modulo e che tutto resti modificabile prima dell'invio.

**Limiti della prova.** Groq gratuito ha limiti di richieste al minuto/giorno e il testo
dettato esce dal PC verso Groq (USA): usare solo dati di prova, mai dati reali dei
clienti. In produzione il modello sarà quello scelto con il cliente (server proprio o
cloud UE).

---

## Dati di test

Caricati a ogni reset con la data di oggi.

**Tecnici** ([`seed/dati/tecnici.json`](seed/dati/tecnici.json)) — login con il CID, la
password non è verificata in sviluppo:

| CID | Nome | Squadra |
|---|---|---|
| `TEC001` | Andrea Marchetti | Senigallia — ha tutti gli ordini e gli avvisi |
| `TEC002` | Giulia Santoni | Senigallia — nessun ordine (per provare la lista vuota) |
| `TEC003` … `TEC005`, `MROSSI`, `LBIANCHI` | | Ancona / Jesi |

**Ordini e avvisi** ([`seed/sap/riceviPM_test.xml`](seed/sap/riceviPM_test.xml)), inviati
come farebbe SAP:

- 6 ordini di lavoro `000090000001` … `000090000006`: attivazioni (ATTI POS, ATTI ADS),
  disattivazione (DISA), sostituzioni contatore (SOST SOS, SOST S01), ZF01.
- 3 avvisi `000400090001` … `000400090003`.
- Tutti assegnati a `TEC001` per oggi
  ([`seed/sap/assegnazioni.json`](seed/sap/assegnazioni.json)).

**Anagrafiche** ([`seed/dati/anagrafiche.json`](seed/dati/anagrafiche.json)): materiali
M001–M015 con giacenze coerenti con `assets/anagrafica/giacenze_magazzini.json`,
magazzini W01–W03, marche contatore, cause e soluzioni, tabelle per gli avvisi
(tipi, priorità, stati), motivi di sospensione, attività e cicli di lavoro.

I file in `seed/dati/` sono montati in sola lettura nel container: per cambiare i dati
modifica i file e lancia `.\backend-locale\reset.ps1`.

---

## Configurazione (`.env`)

Copiato da [`.env.example`](.env.example) al primo avvio; è personale e non va nel
repository.

| Variabile | Default | Scopo |
|---|---|---|
| `BACKEND_DIR` | `../Backend-WFM-VIVA-dev/Backend-WFM-VIVA-dev` | Cartella del codice del backend |
| `PORTA` | `4100` | Porta sul PC (diversa dalla 4000 dello sviluppatore) |
| `SAP_WRITE_MODE` | `off` | `mock` per simulare le risposte SAP all'invio dell'esito |
| `LOG_HTTP` | `base` | Dettaglio dei log (`docker compose logs -f backend`) |
| `GROQ_API_KEY` | *(vuota)* | Chiave Groq dell'assistente AI; vuota = assistente spento (501) |
| `ASSISTENTE_MODELLO` | `openai/gpt-oss-120b` | Modello Groq usato dall'assistente |
| `ASSISTENTE_LOG` | *(vuoto)* | `testo` per scrivere nei log anche il testo dettato |

---

## Struttura

```
backend-locale/
  docker-compose.yml     backend, passerella (porta 4100) e servizio "seed"
  avvia.ps1 / ferma.ps1 / reset.ps1 / test-api.ps1
  comune.ps1             trova Docker (anche con un terminale aperto prima
                         della sua installazione) e controlla che sia avviato
  assistente/
    server.mjs           passerella: rotta dell'assistente AI + inoltro al backend
  seed/
    seed.sh              attende il backend, invia riceviPM e le assegnazioni
    sap/                 messaggio SOAP e assegnazioni di test
    dati/                tecnici e anagrafiche montati nel backend
  test/                  collezione Postman eseguita da Newman e modello AI finto
```

## Limiti

- Nessun collegamento a SAP: gli esiti restano nel backend locale (o simulati con
  `SAP_WRITE_MODE=mock`).
- Le anagrafiche sono ricostruite per i test: codici e strutture rispettano il contratto,
  le descrizioni non sono quelle reali.
- Il comportamento è quello della versione del backend in `BACKEND_DIR`: tienila allineata.
