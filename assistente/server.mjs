// Passerella del backend WFM LOCALE con il servizio assistente AI.
//
// Sta davanti al backend (stessa porta vista dal tablet, 4100) e:
//   - risponde a POST /api/v1/assistente/esito (contratto in
//     lib/core/services/assistente_service.dart dell'app);
//   - inoltra TUTTO il resto al backend senza toccarlo (anche lo stream SSE).
//
// Il codice del backend non viene modificato: quando lo sviluppatore aggiungerà
// la sua versione della rotta, basterà togliere questa passerella.
//
// Nessuna dipendenza: solo Node 20 (http, fetch).

import http from 'node:http';

const PORT = Number(process.env.PORT ?? 4000);
const BACKEND = new URL(process.env.BACKEND_URL ?? 'http://backend:4000');
const LLM_URL = (process.env.ASSISTENTE_LLM_URL || 'https://api.groq.com/openai/v1')
  .replace(/\/+$/, '');
const LLM_KEY = (process.env.GROQ_API_KEY ?? '').trim();
const MODELLO = process.env.ASSISTENTE_MODELLO || 'openai/gpt-oss-120b';
const LOG_TESTO = process.env.ASSISTENTE_LOG === 'testo';

const ROTTA = '/api/v1/assistente/esito';
const MAX_TESTO = 2000;
const CAMPI = ['esito', 'causa', 'soluzione', 'lettura', 'note', 'materiali', 'ore'];
const ESITI = ['SUCCESS', 'POSTPONED', 'FAILED'];

// --- utilità -----------------------------------------------------------------

function log(...a) {
  console.log(new Date().toISOString(), '[assistente]', ...a);
}

function json(res, status, corpo) {
  const testo = JSON.stringify(corpo);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(testo),
  });
  res.end(testo);
}

function leggiCorpo(req, limite) {
  return new Promise((ok, ko) => {
    const pezzi = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limite) {
        ko(Object.assign(new Error('Richiesta troppo grande'), { status: 413 }));
        req.destroy();
      } else pezzi.push(c);
    });
    req.on('end', () => ok(Buffer.concat(pezzi).toString('utf8')));
    req.on('error', ko);
  });
}

function numero(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** GET sul backend con il token del tablet: verifica la sessione e legge i cataloghi. */
async function dalBackend(percorso, authorization) {
  const r = await fetch(new URL(percorso, BACKEND), {
    headers: { authorization: authorization ?? '' },
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 401) throw Object.assign(new Error('401'), { status: 401 });
  if (!r.ok) throw new Error(`backend ${percorso} -> HTTP ${r.status}`);
  return r.json();
}

// --- modello -------------------------------------------------------------------

function promptSistema({ cause, soluzioni, materiali, tipoOdl }) {
  const righe = (l) => l.map((x) => `- ${x}`).join('\n') || '- (nessuno)';
  return `Sei l'assistente dei tecnici sul campo di un'azienda del servizio idrico.
Il tecnico ha dettato, in italiano parlato, cosa ha fatto durante l'intervento${
    tipoOdl ? ` (tipo ordine: ${tipoOdl})` : ''
  }.
Compila una BOZZA dell'esito, che il tecnico ricontrollerà prima dell'invio.

Rispondi SOLO con un oggetto JSON con queste chiavi:
{
  "esito": "SUCCESS" | "POSTPONED" | "FAILED" | null,
  "causa": codice dal catalogo CAUSE oppure null,
  "soluzione": codice dal catalogo SOLUZIONI oppure null,
  "lettura": numero della lettura del contatore oppure null,
  "note": testo pulito e sintetico per i commenti (italiano corretto, niente intercalari),
  "materiali": [ { "codice": codice dal catalogo MATERIALI, "quantita": numero > 0 } ],
  "oreLavoro": numero di ore lavorate oppure null,
  "incerti": elenco delle chiavi su cui non sei sicuro, scelte tra
             "esito","causa","soluzione","lettura","note","materiali","ore"
}

Regole:
- SUCCESS = lavoro eseguito; POSTPONED = rinviato o sospeso (es. cliente assente);
  FAILED = non eseguibile.
- Usa SOLO codici presenti nei cataloghi qui sotto. Se nessun codice corrisponde
  con sicurezza, metti null (o ometti il materiale): non inventare mai.
- Non dedurre numeri che il tecnico non ha detto. Una lettura o una quantità
  capita male va comunque messa in "incerti".
- "mezz'ora" = 0.5, "un'ora e mezza" = 1.5.

CAUSE (codice: descrizione)
${righe(cause.map((c) => `${c.code}: ${c.label}`))}

SOLUZIONI (codice: descrizione)
${righe(soluzioni.map((s) => `${s.code}: ${s.label}`))}

MATERIALI (codice: descrizione, unità)
${righe(materiali.map((m) => `${m.materialCode}: ${m.description}, ${m.unitOfMeasure}`))}`;
}

async function chiediAlModello(sistema, testo) {
  const corpo = {
    model: MODELLO,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: sistema },
      { role: 'user', content: testo },
    ],
  };
  if (MODELLO.startsWith('openai/gpt-oss')) corpo.reasoning_effort = 'low';

  const r = await fetch(`${LLM_URL}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${LLM_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) {
    const dettaglio = (await r.text()).slice(0, 300);
    throw new Error(`modello -> HTTP ${r.status}: ${dettaglio}`);
  }
  const dati = await r.json();
  const contenuto = dati?.choices?.[0]?.message?.content ?? '';
  return JSON.parse(contenuto);
}

/**
 * Controlli fatti dal CODICE, non dal modello: valori ammessi e codici in
 * anagrafica. Un valore inventato viene tolto.
 */
function valida(g, { cause, soluzioni, materiali }) {
  const incerti = new Set(
    (Array.isArray(g.incerti) ? g.incerti : [])
      .map((k) => String(k).toLowerCase())
      .map((k) => (k === 'orelavoro' ? 'ore' : k))
      .filter((k) => CAMPI.includes(k)),
  );

  const esitoRaw = g.esito ? String(g.esito).toUpperCase() : null;
  const esito = ESITI.includes(esitoRaw) ? esitoRaw : null;

  const codice = (v, catalogo) => {
    const c = v === null || v === undefined ? '' : String(v).trim();
    return catalogo.some((x) => x.code === c) ? c : null;
  };

  const lettura = numero(g.lettura);
  const ore = numero(g.oreLavoro ?? g.ore);

  const perCodice = new Map(materiali.map((m) => [m.materialCode, m]));
  const righe = [];
  for (const m of Array.isArray(g.materiali) ? g.materiali : []) {
    const item = perCodice.get(String(m?.codice ?? '').trim());
    const quantita = numero(m?.quantita) ?? 1;
    if (!item || quantita <= 0) {
      if (m?.codice) incerti.add('materiali');
      continue;
    }
    righe.push({
      codice: item.materialCode,
      descrizione: item.description,
      quantita,
      um: item.unitOfMeasure,
    });
  }

  return {
    esito,
    causa: codice(g.causa, cause),
    soluzione: codice(g.soluzione, soluzioni),
    lettura: lettura !== null && lettura >= 0 ? lettura : null,
    note: typeof g.note === 'string' ? g.note.trim().slice(0, 1000) : '',
    materiali: righe,
    oreLavoro: ore !== null && ore > 0 && ore <= 24 ? ore : null,
    incerti: [...incerti],
  };
}

// --- rotta assistente ----------------------------------------------------------

async function assistenteEsito(req, res) {
  const inizio = Date.now();
  let richiesta;
  try {
    richiesta = JSON.parse((await leggiCorpo(req, 16 * 1024)) || '{}');
  } catch (e) {
    return json(res, e.status ?? 400, { error: e.status ? e.message : 'JSON non valido' });
  }

  const testo = typeof richiesta.testo === 'string' ? richiesta.testo.trim() : '';
  const workOrderCode = String(richiesta.workOrderCode ?? '').trim();
  const tipoOdl = richiesta.tipoOdl ? String(richiesta.tipoOdl).trim() : '';
  if (!testo) return json(res, 400, { error: 'Campo "testo" obbligatorio' });
  if (testo.length > MAX_TESTO) {
    return json(res, 400, { error: `Testo troppo lungo (max ${MAX_TESTO} caratteri)` });
  }

  // Sessione del tablet e cataloghi.
  let cataloghi;
  try {
    const auth = req.headers.authorization;
    const [cause, soluzioni, materiali] = await Promise.all([
      dalBackend('/api/v1/anagrafica/causes', auth),
      dalBackend('/api/v1/anagrafica/solutions', auth),
      dalBackend('/api/v1/anagrafica/materials', auth),
    ]);
    cataloghi = { cause, soluzioni, materiali };
  } catch (e) {
    if (e.status === 401) {
      return json(res, 401, { error: 'Sessione assente o scaduta. Effettuare il login.' });
    }
    log('cataloghi non disponibili:', e.message);
    return json(res, 502, { error: 'Backend non raggiungibile' });
  }

  if (!LLM_KEY) {
    return json(res, 501, {
      error: 'Assistente non configurato: manca GROQ_API_KEY in backend-locale/.env',
    });
  }

  try {
    const grezza = await chiediAlModello(promptSistema({ ...cataloghi, tipoOdl }), testo);
    const bozza = valida(grezza, cataloghi);
    log(
      `OdL ${workOrderCode || '-'} ${tipoOdl || ''} ok in ${Date.now() - inizio} ms` +
        ` (${MODELLO}) esito=${bozza.esito ?? '-'} incerti=${bozza.incerti.join(',') || '-'}` +
        (LOG_TESTO ? ` testo="${testo}"` : ''),
    );
    return json(res, 200, bozza);
  } catch (e) {
    log(`OdL ${workOrderCode || '-'} ERRORE dopo ${Date.now() - inizio} ms:`, e.message);
    return json(res, 502, { error: 'Il modello non ha risposto: compilare a mano' });
  }
}

// --- inoltro al backend --------------------------------------------------------

function inoltra(req, res) {
  const p = http.request(
    {
      hostname: BACKEND.hostname,
      port: BACKEND.port,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: BACKEND.host },
    },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    },
  );
  p.on('error', () => {
    if (!res.headersSent) json(res, 502, { error: 'Backend non raggiungibile' });
    else res.destroy();
  });
  // Chiusura dal tablet (es. stream SSE abbandonato): chiude anche verso il backend.
  res.on('close', () => p.destroy());
  req.pipe(p);
}

const server = http.createServer((req, res) => {
  const percorso = (req.url ?? '').split('?')[0].replace(/\/+$/, '');
  if (percorso === ROTTA) {
    if (req.method !== 'POST') return json(res, 405, { error: 'Usare POST' });
    assistenteEsito(req, res).catch((e) => {
      log('errore inatteso:', e);
      if (!res.headersSent) json(res, 500, { error: 'Errore interno' });
    });
    return;
  }
  inoltra(req, res);
});
server.requestTimeout = 0; // upload di allegati lenti e stream SSE

server.listen(PORT, () => {
  log(`in ascolto su ${PORT}, backend ${BACKEND.href}, modello ${MODELLO}` +
    (LLM_KEY ? '' : ' (GROQ_API_KEY assente: la rotta risponde 501)'));
});
