#!/bin/sh
# Carica i dati di test nel backend LOCALE passando dai suoi punti di ingresso
# reali, come farebbero SAP e il pianificatore:
#   1. push SOAP riceviPM (6 OdL + 3 avvisi)      -> POST /soap/pm
#   2. assegnazione al tecnico (cruscotto)          -> POST /api/assegnazioni/bulk
# Le date del messaggio diventano quella del giorno, cosi' i dati restano attuali.
#
# Idempotente: se il backend contiene gia' ordini non fa nulla, per non
# cancellare le prove in corso. Con FORCE=1 prima azzera (POST /api/reset).

set -eu

BACKEND="${BACKEND_URL:-http://backend:4000}"
DIR="$(dirname "$0")/sap"
OGGI="$(date +%Y-%m-%d)"
DATA_ORA="$(date +%Y%m%d%H%M%S)"

echo "[seed] attendo il backend su $BACKEND ..."
i=0
until curl -fsS "$BACKEND/api/health" > /tmp/health.json 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 90 ]; then echo "[seed] backend non raggiungibile, interrompo"; exit 1; fi
  sleep 2
done

ORDINI="$(sed -n 's/.*"ordini":\([0-9]*\).*/\1/p' /tmp/health.json)"
if [ "${FORCE:-0}" != "1" ] && [ "${ORDINI:-0}" -gt 0 ]; then
  echo "[seed] il backend contiene gia' $ORDINI ordini: dati lasciati com'erano."
  exit 0
fi

if [ "${FORCE:-0}" = "1" ]; then
  echo "[seed] reset dei dati (POST /api/reset)"
  curl -fsS -X POST "$BACKEND/api/reset" > /dev/null
fi

echo "[seed] push SOAP riceviPM (data $OGGI)"
sed -e "s/__OGGI__/$OGGI/g" -e "s/__DATA_ORA__/$DATA_ORA/g" "$DIR/riceviPM_test.xml" > /tmp/riceviPM.xml
curl -fsS -X POST "$BACKEND/soap/pm" \
  -H "Content-Type: text/xml; charset=utf-8" \
  --data-binary @/tmp/riceviPM.xml > /dev/null

echo "[seed] assegnazione degli oggetti al tecnico (cruscotto)"
sed -e "s/__OGGI__/$OGGI/g" "$DIR/assegnazioni.json" > /tmp/assegnazioni.json
curl -fsS -X POST "$BACKEND/api/assegnazioni/bulk" \
  -H "Content-Type: application/json" \
  --data-binary @/tmp/assegnazioni.json > /dev/null

curl -fsS "$BACKEND/api/health"
echo
echo "[seed] dati di test caricati."
