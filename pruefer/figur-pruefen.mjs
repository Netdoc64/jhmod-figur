#!/usr/bin/env node
// Prueft eine Figur von der Befehlszeile:
//
//   node pruefer/figur-pruefen.mjs meine-figur.json
//   node pruefer/figur-pruefen.mjs figur.vrm --absicht teilen,verkauf
//
// Eine angepasste Figur (JSON, format/FIGUR.md) oder eine Figurdatei im Format VRM. Die Datei wird nur gelesen.
// Ausgabe: der Befund als JSON. Endet mit 0, wenn die Figur angenommen wird, mit 1, wenn nicht, mit 2 bei falschem Aufruf.

import { readFileSync, statSync } from 'node:fs';
import { pruefeWerte } from './werte.mjs';
import { pruefeVrm } from './vrm.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

export function pruefeDatei(pfad, { absicht = [] } = {}) {
  const grenzen = lies('daten/figur-grenzen.json');
  // Erst die Groesse, dann lesen: eine riesige Datei kommt gar nicht erst in den Speicher.
  const groesse = statSync(pfad).size;
  if (groesse > grenzen.vrm.dateiMax_bytes) {
    return { ok: false, befunde: [{ code: 'groesse', stelle: '', text: `Die Datei hat ${groesse} Bytes. Erlaubt sind höchstens ${grenzen.vrm.dateiMax_bytes}.` }], hinweise: [] };
  }
  const bytes = new Uint8Array(readFileSync(pfad));
  if (bytes[0] === 0x7b || bytes[0] === 0x20 || bytes[0] === 0x0a || bytes[0] === 0x0d) {
    return pruefeWerte(new TextDecoder().decode(bytes), grenzen);
  }
  return pruefeVrm(bytes, grenzen, { absicht, gesichtswerte: lies('format/gesichtswerte.json').namen });
}

if (process.argv[1]?.endsWith('figur-pruefen.mjs')) {
  const [pfad, ...rest] = process.argv.slice(2);
  const i = rest.indexOf('--absicht');
  if (!pfad || pfad.startsWith('--') || (rest.length && i !== 0)) {
    console.error('Aufruf: node pruefer/figur-pruefen.mjs <datei> [--absicht teilen,abgewandelt_teilen,verkauf,ab18]');
    process.exit(2);
  }
  const befund = pruefeDatei(pfad, { absicht: i === 0 ? String(rest[1] ?? '').split(',').filter(Boolean) : [] });
  console.log(JSON.stringify(befund, null, 2));
  process.exit(befund.ok ? 0 : 1);
}
