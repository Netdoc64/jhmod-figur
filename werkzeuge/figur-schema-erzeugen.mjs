// Erzeugt format/figur.schema.json (JSON Schema der angepassten Figur) aus daten/figur-grenzen.json:
//
//   node werkzeuge/figur-schema-erzeugen.mjs            schreibt die Datei
//   node werkzeuge/figur-schema-erzeugen.mjs --pruefen  endet mit 1, wenn die Datei nicht aktuell ist
//
// Das Schema beschreibt die Form. Massgeblich bleibt der Pruefer (pruefer/werte.mjs): nur er sucht auch nach
// Adressen und Programmtext.

import { readFileSync, writeFileSync } from 'node:fs';
import { FORMAT, FASSUNG } from '../pruefer/werte.mjs';

const ziel = new URL('../format/figur.schema.json', import.meta.url);
const g = JSON.parse(readFileSync(new URL('../daten/figur-grenzen.json', import.meta.url), 'utf8')).werte;
const text = (max, description) => ({ type: 'string', minLength: 1, maxLength: max, description });

const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://github.com/Netdoc64/jhmod-figur/blob/main/format/figur.schema.json',
  title: 'Angepasste Figur',
  description: 'Werte auf einer Grundfigur: Gesichtsform, Haare, Kleidung, Farben, Körperbau. Erzeugt aus daten/figur-grenzen.json; nicht von Hand ändern. Beschreibung: format/FIGUR.md.',
  type: 'object',
  additionalProperties: false,
  required: ['format', 'fassung', 'id', 'titel', 'basiert_auf', 'angaben'],
  properties: {
    format: { const: FORMAT },
    fassung: { const: FASSUNG },
    id: { type: 'string', pattern: g.idMuster, description: 'Kennung der Figur.' },
    titel: text(g.titelMax, 'Name der Figur, wie ihn ein Mensch liest.'),
    basiert_auf: { enum: g.grundfiguren, description: 'Die Grundfigur, auf der die Werte liegen.' },
    regler: {
      type: 'object',
      additionalProperties: false,
      description: `Je Regler ein Wert von ${g.reglerMin} bis ${g.reglerMax}; 0 oder fehlend ist die Grundfigur.`,
      properties: Object.fromEntries(Object.entries(g.regler).map(([n, r]) => [n, { type: 'number', minimum: g.reglerMin, maximum: g.reglerMax, description: `${r.titel}: von ${r.niedrig} bis ${r.hoch}.` }])),
    },
    haare: { enum: Object.keys(g.haare), description: 'Form der Haare.' },
    kleidung: { enum: Object.keys(g.kleidung), description: 'Form der Kleidung.' },
    farben: {
      type: 'object',
      additionalProperties: false,
      description: 'Farben, die von der Grundfigur abweichen.',
      properties: Object.fromEntries(Object.entries(g.farben).map(([n, f]) => [n, { type: 'string', pattern: g.farbMuster, description: f.titel }])),
    },
    angaben: {
      type: 'object',
      additionalProperties: false,
      required: g.angabenFelder,
      properties: {
        herkunft: text(g.textMax, 'Woher die Figur kommt.'),
        lizenz: text(g.textMax, 'Unter welcher Lizenz die Werte stehen.'),
        alterseinstufung: { enum: g.alterseinstufungen, description: 'Für wen die Figur gedacht ist.' },
      },
    },
  },
};

const neu = `${JSON.stringify(schema, null, 2)}\n`;
if (process.argv.includes('--pruefen')) {
  let alt = '';
  try {
    alt = readFileSync(ziel, 'utf8').replaceAll('\r\n', '\n');
  } catch {
    // fehlt: nicht aktuell
  }
  if (alt !== neu) {
    console.error('format/figur.schema.json ist nicht aktuell: node werkzeuge/figur-schema-erzeugen.mjs');
    process.exit(1);
  }
} else {
  writeFileSync(ziel, neu);
}
