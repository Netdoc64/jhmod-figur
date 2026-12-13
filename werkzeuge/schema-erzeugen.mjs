// Erzeugt format/figur-steuerung.schema.json aus der Tabelle im Zeichner (zeichner/pose.mjs) und den Grenzen
// (daten/zeichner-grenzen.json), damit Schema und Zeichner nie auseinanderlaufen:
//
//   node werkzeuge/schema-erzeugen.mjs            schreibt die Datei
//   node werkzeuge/schema-erzeugen.mjs --pruefen  bricht ab, wenn sie veraltet ist

import { readFileSync, writeFileSync } from 'node:fs';
import { NACHRICHTEN } from '../zeichner/pose.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const ziel = new URL('../format/figur-steuerung.schema.json', import.meta.url);

export function schema() {
  const g = lies('daten/zeichner-grenzen.json').steuerung;
  const name = { type: 'string', pattern: '^[a-z][a-z0-9_]{0,31}$' };
  const felder = {
    zug: { type: 'string', minLength: 1, maxLength: g.zugIdMax, description: 'Kennung des Zugs; gleich fuer alle Nachrichten dieses Zugs.' },
    generation: { type: 'integer', minimum: 0, maximum: g.generationMax, description: 'Waechst mit jedem Zug. Ein Halt verwirft alles bis zu seiner Generation.' },
    namen: { type: 'array', minItems: 1, maxItems: g.namenMax, uniqueItems: true, items: { type: 'string', maxLength: 40 }, description: 'Namen der Werte je Bild, in der Reihenfolge der Bilder. Vorgabe: format/gesichtswerte.json. Unbekannte Namen werden uebergangen.' },
    bildrate: { type: 'integer', minimum: g.bildrateMin, maximum: g.bildrateMax, description: `Bilder je Sekunde der Werte. Vorgabe ${g.bildrateVorgabe}.` },
    ab_ms: { type: 'number', minimum: 0, maximum: g.zeitMax_ms, description: 'Zeit des ersten Bilds auf der Tonspur des Zugs.' },
    bilder: { type: 'array', minItems: 1, maxItems: g.bilderJeNachrichtMax, items: { type: 'array', items: { type: 'number' } }, description: 'Je Bild so viele Werte wie namen, je 0 bis 1 (wird begrenzt).' },
    t_ms: { type: 'number', minimum: 0, maximum: g.zeitMax_ms, description: 'Stelle der Tonspur, die gerade zu hoeren ist.' },
    laeuft: { type: 'boolean', description: 'false: der Ton steht an dieser Stelle. Vorgabe true.' },
    name,
    geste: name,
    an: { type: 'boolean' },
    verringern: { type: 'boolean' },
    folgen: { type: 'boolean', description: 'true: die Kamera folgt dem Gespraech. false: sie steht in der genannten Einstellung.' },
    einstellung: { ...name, description: 'Einstellung aus daten/kamera.json, in der die Kamera steht, wenn sie nicht folgt. Unbekanntes wird die Ruhe.' },
    akku: { type: 'boolean', description: 'true: der Rechner laeuft auf Akku.' },
  };
  const wozu = {
    zug: 'Beginn eines Zugs. Verwirft die Bilder des vorigen Zugs.',
    werte: 'Bilder des Lippenbilds. Duerfen in Stuecken und vor dem Ton kommen.',
    uhr: 'Abspielzeit des Tons. Ohne neue Uhr laeuft das Lippenbild nur kurz weiter (daten/zeichner-grenzen.json, uhr.ausfall_ms).',
    ende: 'Der Ton des Zugs ist zu Ende.',
    halt: 'Sofort still. Alles mit dieser oder einer aelteren Generation wird verworfen, auch was spaeter noch ankommt.',
    stimmung: 'Stimmung, in der die Figur ruht, und optional eine Geste. Unbekanntes wird neutral bzw. faellt weg.',
    haltung: 'ruhe, zuhoeren, denken oder sprechen.',
    pause: 'Der Zeichner steht (verdeckt, minimiert, gesperrt).',
    bewegung: 'Bewegung verringern: kein Wiegen, kein wandernder Blick.',
    stufe: 'Bildqualitaet aus daten/zeichner-grenzen.json (stufen): deckelt die Bildrate der Detailstufe.',
    kamera: 'Kamera: dem Gespraech folgen oder in einer Einstellung stehen (daten/kamera.json).',
    strom: 'Stromquelle: auf Akku geht der Zeichner eine Detailstufe herunter (daten/detailstufen.json).',
  };
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'figur-steuerung.schema.json',
    title: 'Steuerformat der Figur, Fassung 1',
    description: 'Nachrichten vom Host an den Zeichner. Erzeugt von werkzeuge/schema-erzeugen.mjs; nicht von Hand aendern.',
    oneOf: Object.entries(NACHRICHTEN).map(([art, form]) => ({
      title: art,
      description: wozu[art],
      type: 'object',
      additionalProperties: false,
      required: ['art', ...form.pflicht],
      properties: { art: { const: art }, ...Object.fromEntries([...form.pflicht, ...form.erlaubt].map((f) => [f, felder[f]])) },
    })),
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').pop())) {
  const neu = `${JSON.stringify(schema(), null, 2)}\n`;
  if (process.argv.includes('--pruefen')) {
    let alt = '';
    try { alt = readFileSync(ziel, 'utf8'); } catch { /* fehlt */ }
    if (alt !== neu) { console.error('veraltet: format/figur-steuerung.schema.json (node werkzeuge/schema-erzeugen.mjs)'); process.exit(1); }
    console.log('Schema aktuell');
  } else {
    writeFileSync(ziel, neu);
    console.log('geschrieben: format/figur-steuerung.schema.json');
  }
}
