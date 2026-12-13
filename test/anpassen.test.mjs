// Angepasste Figur im Zeichner: Masse, Haare und Kleidung in den Grenzen des Zeichners. Was die Figur nicht nennt
// oder falsch nennt, aendert nichts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MASSE, formFuer, masseFuer } from '../zeichner/gesicht.mjs';
import { WGSL, wgsl } from '../zeichner/raum.mjs';
import { erzeugeFlach } from '../zeichner/flach.mjs';
import { anwenden, pruefeWerte } from '../pruefer/werte.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const grenzen = lies('daten/zeichner-grenzen.json');
const figurGrenzen = lies('daten/figur-grenzen.json');
const funke = lies('figuren/funke/figur.json');
const koerper = lies('daten/koerper.json');
const beispiele = lies('format/figur-beispiele.json');
const angepasst = (i) => anwenden(funke, pruefeWerte(beispiele.gueltig[i], figurGrenzen).figur, figurGrenzen);

test('Masse: ohne Angabe wie die Grundfigur, mit Angabe malgenommen, immer in den Grenzen', () => {
  const anteil = grenzen.figur.masseAnteil;
  assert.deepEqual(masseFuer(funke, anteil), { ...MASSE });
  assert.deepEqual(masseFuer({}, anteil), { ...MASSE });
  assert.deepEqual(masseFuer(null, anteil), { ...MASSE });
  const m = masseFuer({ masse: { kopf: [1.1, 1, 1], iris: 0.9, augeX: 99, halsR: -4, unbekannt: 3, schulter: 'breit', augeR: [NaN, '2'] } }, anteil);
  assert.ok(Math.abs(m.kopf[0] - MASSE.kopf[0] * 1.1) < 1e-9);
  assert.equal(m.kopf[1], MASSE.kopf[1]);
  assert.ok(Math.abs(m.iris - MASSE.iris * 0.9) < 1e-9);
  assert.ok(Math.abs(m.augeX - MASSE.augeX * anteil[1]) < 1e-9, 'zu gross wird auf die Grenze gesetzt');
  assert.ok(Math.abs(m.halsR - MASSE.halsR * anteil[0]) < 1e-9, 'zu klein auch');
  assert.equal(m.unbekannt, undefined);
  assert.deepEqual(m.schulter, MASSE.schulter);
  assert.deepEqual(m.augeR, MASSE.augeR);
  assert.deepEqual(masseFuer({ masse: { kopf: [2, 2, 2] } }), { ...MASSE }, 'ohne Grenzen aendert eine Figur nichts');
  assert.ok(Object.isFrozen(MASSE) && MASSE.kopf[0] === 0.84, 'die Masse der Grundfigur bleiben');
});

test('Formen: alle Zahlen noetig, jede in ihrem Bereich', () => {
  const b = grenzen.figur.haare;
  assert.deepEqual(formFuer({ ansatz: 0.5, seite: 0, oben: 0.1 }, b), { ansatz: 0.5, seite: 0, oben: 0.1 });
  assert.deepEqual(formFuer({ ansatz: 9, seite: -9, oben: 0.1, fremd: 1 }, b), { ansatz: b.ansatz[1], seite: b.seite[0], oben: 0.1 });
  for (const roh of [undefined, null, 'kurz', {}, { ansatz: 0.5, seite: 0 }, { ansatz: 0.5, seite: 0, oben: '0.1' }, { ansatz: NaN, seite: 0, oben: 0 }]) {
    assert.equal(formFuer(roh, b), null);
  }
  assert.equal(formFuer({ ansatz: 0.5, seite: 0, oben: 0.1 }, undefined), null);
});

test('Grenzen des Zeichners decken die Formen und Regler der angepassten Figur', () => {
  const g = figurGrenzen.werte;
  assert.deepEqual(grenzen.figur.haare, g.haareZahlen);
  assert.deepEqual(grenzen.figur.kleidung, g.kleidungZahlen);
  const [min, max] = grenzen.figur.masseAnteil;
  for (const [name, r] of Object.entries(g.regler)) {
    for (const w of r.wirkung) assert.ok(1 - w.anteil >= min && 1 + w.anteil <= max, `${name}: der Zeichner wuerde den Regler kappen`);
  }
  for (const i of beispiele.gueltig.keys()) {
    const f = angepasst(i);
    const m = masseFuer(f, grenzen.figur.masseAnteil);
    for (const [name, wert] of Object.entries(MASSE)) assert.equal(Array.isArray(m[name]), Array.isArray(wert), name);
    if (f.haare) assert.deepEqual(formFuer(f.haare, grenzen.figur.haare), f.haare);
    if (f.kleidung) assert.deepEqual(formFuer(f.kleidung, grenzen.figur.kleidung), f.kleidung);
  }
});

test('Zeichenprogramm: mit den Massen einer angepassten Figur vollstaendig, die Grundfigur unveraendert', () => {
  assert.equal(wgsl(MASSE), WGSL);
  const m = masseFuer(angepasst(0), grenzen.figur.masseAnteil);
  const programm = wgsl(m);
  assert.notEqual(programm, WGSL);
  assert.ok(!programm.includes('${') && !programm.includes('undefined') && !programm.includes('NaN'));
  assert.ok(programm.includes(`const KOPF_R = vec3f(${m.kopf[0]}, ${m.kopf[1]}, ${m.kopf[2]});`));
  for (const feld of ['haare: vec4f', 'kleid: vec4f', 'form: vec4f', 'form2: vec4f', 'const HALS_R']) assert.ok(WGSL.includes(feld), feld);
});

test('Ersatzbild: zeichnet Grundfigur und angepasste Figur ohne Fehler, Haare und Kleidung in ihren Farben', () => {
  const pose = { werte: new Float32Array(52), kopf: { nick: 2, dreh: -3, neig: 1 }, blick: { x: 0.1, y: 0 } };
  const male = (figur) => {
    const farben = new Set();
    const ctx = new Proxy({}, {
      get: (ziel, name) => (name in ziel ? ziel[name] : () => ({ addColorStop() {} })),
      set: (ziel, name, wert) => { if (name === 'fillStyle') farben.add(wert); ziel[name] = wert; return true; },
    });
    const z = erzeugeFlach({ width: 300, height: 400, getContext: () => ctx }, figur, koerper, grenzen);
    z.zeichne(pose);
    return farben;
  };
  const grund = male(funke);
  assert.ok(grund.has(funke.farben.haut));
  const f = angepasst(0);
  const farben = male(f);
  assert.ok(farben.has(f.farben.haare) && farben.has(f.farben.kleidung) && farben.has(f.farben.haut));
  assert.ok(!grund.has(f.farben.haare) && !grund.has(f.farben.kleidung));
  // Eine Figur, die Formen nennt, aber Unsinn als Zahlen: gezeichnet wird ohne Haare und ohne Schnitt, das Kleid
  // behaelt seine Farbe.
  const kaputt = male({ ...f, haare: { ansatz: 'hoch' }, kleidung: 7 });
  assert.ok(!kaputt.has(f.farben.haare) && kaputt.has(f.farben.kleidung));
});
