// Rechnet den Eintrag fuer daten/sperrliste.json zu einem Wort oder Wortpaar:
//
//   node werkzeuge/sperrwort.mjs "wort" "zwei worte"
//
// Die Liste nennt gesperrte Woerter nur als Pruefsumme, damit sie selbst nichts verraet.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const liste = JSON.parse(readFileSync(new URL('../daten/sperrliste.json', import.meta.url), 'utf8'));

/** Kleinschreibung, nur Buchstaben und Ziffern, Woerter mit einem Leerzeichen getrennt. */
export const woerter = (text) => text.toLowerCase().match(/[a-z0-9äöüß]+/g) ?? [];
export const summe = (wort, salz = liste.salz) => createHash('sha256').update(`${salz}:${wort}`).digest('hex').slice(0, 24);

if (process.argv[1]?.endsWith('sperrwort.mjs')) {
  for (const a of process.argv.slice(2)) console.log(`"${summe(woerter(a).join(' '))}"`);
}
