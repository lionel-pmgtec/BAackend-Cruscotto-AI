// Modello AI FINTO per test-api.ps1: imita /chat/completions di Groq con una
// risposta fissa. Contiene apposta un materiale e una causa inesistenti, per
// verificare che la passerella li scarti.
import http from 'node:http';

const risposta = {
  esito: 'success',
  causa: 'C99',
  soluzione: 'S01',
  lettura: '1250,5',
  note: 'Sostituito il contatore.',
  materiali: [
    { codice: 'M001', quantita: 1 },
    { codice: 'M999', quantita: 2 },
  ],
  oreLavoro: 1.5,
  incerti: ['lettura', 'campo-sconosciuto'],
};

http
  .createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: JSON.stringify(risposta) } }],
      }));
    });
  })
  .listen(4000, () => console.log('llm-finto in ascolto su 4000'));
