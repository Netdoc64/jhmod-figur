// Datendateien: Stimmungen, Grenzen, Figur, Schema. Was der Zeichner nimmt, muss dort stehen und umgekehrt.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GESICHTSWERTE, NACHRICHTEN } from '../zeichner/pose.mjs';
import { MASSE, farbe, gesichtsform } from '../zeichner/gesicht.mjs';
import { WGSL } from '../zeichner/raum.mjs';
import { NAMEN, probeBilder } from '../zeichner/testseite/probe.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const stimmungen = lies('daten/stimmungen.json');
const grenzen = lies('daten/zeichner-grenzen.json');
const figur = lies('figuren/funke/figur.json');
const NAME = /^[a-z][a-z0-9_]{0,31}$/;

test('Stimmungen, Haltungen und Gesten: Namen in der Form des Vertrags, Werte bekannt und 0 bis 1', () => {
  for (const tafel of [stimmungen.stimmungen, stimmungen.haltungen]) {
    for (const [name, e] of Object.entries(tafel)) {
      assert.match(name, NAME);
      assert.ok(e.titel && e.titel.length <= 40, name);
      for (const [w, x] of Object.entries(e.werte)) {
        assert.ok(GESICHTSWERTE.includes(w), `${name}: ${w} ist kein Gesichtswert`);
        assert.ok(x >= 0 && x <= 1, `${name}.${w}`);
      }
      for (const [achse, grad] of Object.entries(e.kopf)) {
        assert.ok(['nick', 'dreh', 'neig'].includes(achse), `${name}: ${achse}`);
        assert.ok(Math.abs(grad) <= grenzen.kopfMax_grad);
      }
    }
  }
  assert.ok(stimmungen.stimmungen[stimmungen.neutral], 'neutral gibt es');
  assert.deepEqual(stimmungen.stimmungen[stimmungen.neutral].werte, {});
  assert.ok(stimmungen.haltungen[stimmungen.ruhehaltung]);
  for (const [name, g] of Object.entries(stimmungen.gesten)) {
    assert.match(name, NAME);
    assert.ok(g.dauer_ms >= 200 && g.dauer_ms <= 5000);
    assert.equal(g.kopf[0][0], 0);
    assert.equal(g.kopf.at(-1)[0], 1);
    assert.deepEqual(g.kopf.at(-1).slice(1), [0, 0, 0], `${name} endet in der Ruhelage`);
    g.kopf.forEach((p, i) => {
      assert.equal(p.length, 4);
      if (i) assert.ok(p[0] > g.kopf[i - 1][0], `${name}: Zeiten steigen`);
      for (const grad of p.slice(1)) assert.ok(Math.abs(grad) <= grenzen.kopfMax_grad);
    });
  }
});

test('Grenzen: Stufen haben eine Bildrate, die Vorgabe gibt es', () => {
  assert.ok(grenzen.stufen[grenzen.stufeVorgabe]);
  for (const s of Object.values(grenzen.stufen)) assert.ok(s.bildrate >= 5 && s.bildrate <= 120 && s.titel);
  const g = grenzen.steuerung;
  assert.ok(g.bildrateMin <= g.bildrateVorgabe && g.bildrateVorgabe <= g.bildrateMax);
  assert.ok(g.bilderJeNachrichtMax <= g.bilderJeZugMax);
});

test('Beispielfigur: alle Farben, die die Zeichner brauchen, als #rrggbb; Herkunft und Lizenz genannt', () => {
  for (const n of ['haut', 'linie', 'augweiss', 'auge', 'lippe', 'innen', 'zunge', 'zahn', 'ring']) {
    assert.match(figur.farben[n], /^#[0-9a-f]{6}$/, n);
  }
  assert.deepEqual(farbe('#ff0080'), [1, 0, 128 / 255]);
  assert.deepEqual(farbe('rot'), [0.5, 0.5, 0.5]);
  assert.match(figur.farben.kleidung, /^#[0-9a-f]{6}$/, 'das Kleid der mitgelieferten Figur hat eine eigene Farbe');
  assert.ok(figur.herkunft && figur.lizenz && figur.alt);
});

test('Gesichtsform: geschlossener Mund ist eine Linie, offener Kiefer oeffnet nach unten, m/b/p schliesst', () => {
  const w = new Float32Array(GESICHTSWERTE.length);
  const setze = (werte) => { w.fill(0); for (const [n, x] of Object.entries(werte)) w[GESICHTSWERTE.indexOf(n)] = x; return gesichtsform(w, {}); };
  const zu = setze({});
  assert.equal(zu.oben, 0);
  assert.equal(zu.unten, -0);
  const offen = setze({ jawOpen: 1 });
  assert.ok(offen.oben > 0 && offen.unten < -0.2 && offen.zaehne === 1);
  const mbp = setze({ jawOpen: 0.4, mouthClose: 0.4 });
  assert.equal(mbp.spalt, 0);
  assert.equal(mbp.oben - mbp.unten, 0);
  const spitz = setze({ mouthPucker: 1 });
  assert.ok(spitz.halb < zu.halb * 0.6, 'Spitzmund ist schmal');
  const froh = setze({ mouthSmileLeft: 1, mouthSmileRight: 1 });
  assert.ok(froh.ecke > 0, 'Mundwinkel gehen hoch');
  const lid = setze({ eyeBlinkLeft: 1 });
  assert.deepEqual([lid.lid[0], lid.lid[1]], [1, 0], 'Index 0 ist die linke Seite der Figur');
});

test('Zeichenprogramm: alle Masse eingesetzt, Uniform-Block so gross wie der Puffer', () => {
  assert.ok(!WGSL.includes('${') && !WGSL.includes('undefined') && !WGSL.includes('NaN'));
  assert.ok(WGSL.includes(`const NACKEN = ${MASSE.nacken};`));
  const block = WGSL.slice(WGSL.indexOf('struct U {'), WGSL.indexOf('};'));
  const zahlen = [...block.matchAll(/:\s*(vec4f|vec2f|f32)/g)].reduce((s, m) => s + { vec4f: 4, vec2f: 2, f32: 1 }[m[1]], 0);
  const quelle = readFileSync(new URL('../zeichner/raum.mjs', import.meta.url), 'utf8');
  assert.equal(zahlen, Number(/const FELDER = (\d+);/.exec(quelle)[1]));
});

test('Schema des Steuerformats ist aktuell und nennt dieselben Felder wie der Zeichner', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../werkzeuge/schema-erzeugen.mjs', import.meta.url)), '--pruefen']);
  const schema = lies('format/figur-steuerung.schema.json');
  assert.deepEqual(schema.oneOf.map((s) => s.title).sort(), Object.keys(NACHRICHTEN).sort());
  for (const s of schema.oneOf) {
    const form = NACHRICHTEN[s.title];
    assert.deepEqual(s.required, ['art', ...form.pflicht]);
    assert.deepEqual(Object.keys(s.properties).sort(), ['art', ...form.pflicht, ...form.erlaubt].sort());
    for (const [f, p] of Object.entries(s.properties)) assert.ok(p && (p.type || p.const), `${s.title}.${f} hat keine Beschreibung im Schema`);
  }
});

test('Probesatz der Testseite: Werte 0 bis 1, m/b/p schliesst, Vokale oeffnen', () => {
  const bilder = probeBilder('Mama, oh!', 60);
  assert.ok(bilder.length > 20);
  for (const b of bilder) {
    assert.equal(b.length, NAMEN.length);
    for (const x of b) assert.ok(x >= 0 && x <= 1);
  }
  const kiefer = bilder.map((b) => b[NAMEN.indexOf('jawOpen')]);
  assert.ok(Math.max(...kiefer) > 0.5);
  assert.ok(kiefer.at(-1) < 0.05, 'am Ende zu');
  for (const n of NAMEN) assert.ok(GESICHTSWERTE.includes(n));
});
