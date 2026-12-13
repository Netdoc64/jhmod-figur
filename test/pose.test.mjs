// Ablauf des Zeichners: Lippenbild im Takt der Uhr, Halt, alte Zuege, Stimmung, Pause.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GESICHTSWERTE, NACHRICHTEN, erzeugePose, pruefeNachricht } from '../zeichner/pose.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const stimmungen = lies('daten/stimmungen.json');
const grenzen = lies('daten/zeichner-grenzen.json');
const gesichtswerte = lies('format/gesichtswerte.json');
const beispiele = lies('format/beispiele.json');

const neu = () => erzeugePose({ stimmungen, grenzen, mundVorsilben: gesichtswerte.mundVorsilben, zufall: () => 0.5 });
const wert = (pose, name) => pose.werte[GESICHTSWERTE.indexOf(name)];
const nahe = (a, b, toleranz = 0.02) => assert.ok(Math.abs(a - b) <= toleranz, `${a} statt ${b}`);

/** Ein Zug mit 60 Bildern je Sekunde, jawOpen steigt von 0 auf 1 ueber eine Sekunde. */
function zug(p, id, generation, jetzt = 0) {
  assert.deepEqual(p.nachricht({ art: 'zug', zug: id, generation, namen: ['jawOpen', 'mouthSmileLeft'], bildrate: 60 }, jetzt), { ok: true });
  const bilder = Array.from({ length: 61 }, (_, i) => [i / 60, 0]);
  assert.deepEqual(p.nachricht({ art: 'werte', zug: id, generation, ab_ms: 0, bilder }, jetzt), { ok: true });
}

/** Laesst die Zeit in kleinen Schritten laufen, damit die Glaettung ankommt. */
function laufen(p, von, bis, schritt = 16) {
  let pose;
  for (let t = von; t <= bis; t += schritt) pose = p.bild(t);
  return pose;
}

test('die Namen der Gesichtswerte sind dieselben wie in format/gesichtswerte.json', () => {
  assert.deepEqual([...GESICHTSWERTE], gesichtswerte.namen);
  assert.equal(GESICHTSWERTE.length, 52);
  assert.equal(new Set(GESICHTSWERTE).size, 52);
});

test('das Lippenbild folgt der Uhr, nicht der Ankunft der Werte', () => {
  const p = neu();
  zug(p, 'a', 1);
  laufen(p, 0, 200);
  assert.equal(p.bild(200).sprechend, false, 'ohne Uhr kein Lippenbild');
  p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 500 }, 1000);
  const pose = laufen(p, 1000, 1100, 10);
  assert.equal(pose.sprechend, true);
  nahe(wert(pose, 'jawOpen'), 0.6, 0.03); // 500 ms + 100 ms seit der Uhr
});

test('zwischen zwei Bildern wird gemischt', () => {
  const p = neu();
  p.nachricht({ art: 'zug', zug: 'a', generation: 1, namen: ['jawOpen'], bildrate: 10 }, 0);
  p.nachricht({ art: 'werte', zug: 'a', generation: 1, ab_ms: 0, bilder: [[0], [1], [1], [1], [1], [1]] }, 0);
  p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 50, laeuft: false }, 0);
  nahe(wert(laufen(p, 0, 600), 'jawOpen'), 0.5);
});

test('steht die Uhr, steht der Mund an dieser Stelle', () => {
  const p = neu();
  zug(p, 'a', 1);
  p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 300, laeuft: false }, 0);
  nahe(wert(laufen(p, 0, 2000), 'jawOpen'), 0.3);
});

test('faellt die Uhr aus, schliesst der Mund nach der Frist aus den Grenzen', () => {
  const p = neu();
  zug(p, 'a', 1);
  p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 0 }, 0);
  assert.equal(laufen(p, 0, grenzen.uhr.ausfall_ms - 20).sprechend, true);
  const pose = laufen(p, grenzen.uhr.ausfall_ms + 1, grenzen.uhr.ausfall_ms + 600);
  assert.equal(pose.sprechend, false);
  nahe(wert(pose, 'jawOpen'), 0);
});

test('Halt: Mund im selben Bild zu, und der alte Zug kommt nie wieder', () => {
  const p = neu();
  zug(p, 'a', 3);
  p.nachricht({ art: 'uhr', zug: 'a', generation: 3, t_ms: 800 }, 0);
  assert.ok(wert(laufen(p, 0, 100), 'jawOpen') > 0.5);
  assert.deepEqual(p.nachricht({ art: 'halt', generation: 3 }, 100), { ok: true });
  const gleich = p.bild(100);
  assert.equal(gleich.sprechend, false);
  assert.equal(wert(gleich, 'jawOpen'), 0, 'im selben Bild still');
  // Nachzuegler des alten Zugs werden angenommen, aber nie gezeigt.
  for (const m of [
    { art: 'werte', zug: 'a', generation: 3, ab_ms: 0, bilder: [[1, 1]] },
    { art: 'uhr', zug: 'a', generation: 3, t_ms: 900 },
    { art: 'zug', zug: 'a', generation: 3 },
    { art: 'zug', zug: 'b', generation: 2 },
  ]) {
    const a = p.nachricht(m, 120);
    assert.equal(a.ok, true);
    assert.ok(a.verworfen, JSON.stringify(m));
  }
  assert.equal(laufen(p, 120, 600).sprechend, false);
  assert.equal(p.stand().zug, null);
  assert.equal(p.stand().verworfen, 4);
});

test('ein neuer Zug verdraengt den alten; dessen Werte gelten nicht mehr', () => {
  const p = neu();
  zug(p, 'a', 1);
  zug(p, 'b', 2);
  assert.ok(p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 900 }, 0).verworfen);
  assert.equal(laufen(p, 0, 200).sprechend, false);
  p.nachricht({ art: 'uhr', zug: 'b', generation: 2, t_ms: 0, laeuft: false }, 200);
  assert.equal(p.bild(210).sprechend, true);
  assert.ok(p.nachricht({ art: 'zug', zug: 'c', generation: 1 }, 220).verworfen, 'aeltere Generation als der laufende Zug');
});

test('unbekannte Stimmung wird neutral, unbekannte Geste faellt weg', () => {
  const p = neu();
  p.nachricht({ art: 'stimmung', name: 'freudig' }, 0);
  assert.ok(wert(laufen(p, 0, 1500), 'mouthSmileLeft') > 0.4);
  assert.deepEqual(p.nachricht({ art: 'stimmung', name: 'grimmig_wie_nie', geste: 'salto' }, 1500), { ok: true });
  assert.equal(p.stand().stimmung, 'neutral');
  const pose = laufen(p, 1500, 4000);
  nahe(wert(pose, 'mouthSmileLeft'), 0);
});

test('beim Sprechen gehoert der Mund dem Lippenbild, der Rest der Stimmung', () => {
  const p = neu();
  p.nachricht({ art: 'stimmung', name: 'freudig' }, 0);
  laufen(p, 0, 1500);
  zug(p, 'a', 1, 1500); // mouthSmileLeft im Lippenbild ist 0
  p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 500, laeuft: false }, 1500);
  const pose = laufen(p, 1500, 2500);
  nahe(wert(pose, 'mouthSmileLeft'), 0, 0.01);
  nahe(wert(pose, 'jawOpen'), 0.5);
  assert.ok(wert(pose, 'cheekSquintLeft') > 0.3, 'Wangen bleiben freudig');
  // Nach dem Halt kommt das Laecheln zurueck.
  p.nachricht({ art: 'halt', generation: 1 }, 2500);
  assert.ok(wert(laufen(p, 2500, 3500), 'mouthSmileLeft') > 0.4);
});

test('Geste bewegt den Kopf und endet von selbst', () => {
  const p = neu();
  p.nachricht({ art: 'bewegung', verringern: true }, 0);
  p.bild(0);
  p.nachricht({ art: 'stimmung', name: 'neutral', geste: 'nicken' }, 0);
  const mitten = p.bild(stimmungen.gesten.nicken.dauer_ms * 0.2);
  assert.ok(mitten.kopf.nick > 6, `nick ${mitten.kopf.nick}`);
  const danach = laufen(p, 1000, 3000);
  nahe(danach.kopf.nick, 0, 0.05);
});

test('Bewegung verringern: kein Wiegen, Blick bleibt in der Mitte', () => {
  const p = neu();
  p.nachricht({ art: 'bewegung', verringern: true }, 0);
  const pose = laufen(p, 0, 5000);
  assert.equal(pose.kopf.dreh, 0);
  assert.equal(pose.kopf.neig, 0);
  assert.equal(pose.blick.x, 0);
  const q = neu();
  let bewegt = 0;
  for (let t = 0; t <= 5000; t += 16) bewegt = Math.max(bewegt, Math.abs(q.bild(t).kopf.dreh));
  assert.ok(bewegt > 0.5 && bewegt <= grenzen.wiegen.grad + 0.001);
});

test('Blinzeln schliesst beide Augen kurz und kommt wieder', () => {
  const p = neu();
  let zu = 0;
  let offenDanach = false;
  for (let t = 0; t <= 12000; t += 10) {
    const lid = wert(p.bild(t), 'eyeBlinkLeft');
    if (lid > 0.9) zu += 1;
    if (zu > 0 && lid === 0) offenDanach = true;
  }
  assert.ok(zu >= 1, 'mindestens ein Lidschlag in 12 Sekunden');
  assert.ok(offenDanach);
});

test('Pause: das Bild steht, und danach gibt es keinen Zeitsprung', () => {
  const p = neu();
  p.nachricht({ art: 'stimmung', name: 'ueberrascht' }, 0);
  const vorher = Float32Array.from(laufen(p, 0, 100).werte);
  p.nachricht({ art: 'pause', an: true }, 100);
  const steht = p.bild(60000);
  assert.equal(steht.pausiert, true);
  assert.deepEqual(Float32Array.from(steht.werte), vorher);
  p.nachricht({ art: 'pause', an: false }, 60000);
  const weiter = p.bild(60000);
  assert.equal(weiter.pausiert, false);
  nahe(wert(weiter, 'browInnerUp'), vorher[GESICHTSWERTE.indexOf('browInnerUp')], 0.001);
});

test('Stufe und Haltung: Unbekanntes faellt auf die Vorgabe', () => {
  const p = neu();
  p.nachricht({ art: 'stufe', name: 'sparsam' }, 0);
  assert.equal(p.stand().bildrate, grenzen.stufen.sparsam.bildrate);
  p.nachricht({ art: 'stufe', name: 'riesig' }, 0);
  assert.equal(p.stand().stufe, grenzen.stufeVorgabe);
  p.nachricht({ art: 'haltung', name: 'zuhoeren' }, 0);
  assert.equal(p.stand().haltung, 'zuhoeren');
  p.nachricht({ art: 'haltung', name: 'fliegen' }, 0);
  assert.equal(p.stand().haltung, stimmungen.ruhehaltung);
});

test('Werte werden begrenzt; Unsinn in einem Bild wird 0; falsche Breite wird abgelehnt', () => {
  const p = neu();
  p.nachricht({ art: 'zug', zug: 'a', generation: 1, namen: ['jawOpen', 'gibtEsNicht', 'browInnerUp'] }, 0);
  assert.deepEqual(p.nachricht({ art: 'werte', zug: 'a', generation: 1, ab_ms: 0, bilder: [[7, 1, -3], [null, 1, 'x']] }, 0), { ok: true });
  p.nachricht({ art: 'uhr', zug: 'a', generation: 1, t_ms: 0, laeuft: false }, 0);
  const pose = laufen(p, 0, 600);
  nahe(wert(pose, 'jawOpen'), 1);
  assert.equal(wert(pose, 'browInnerUp'), 0);
  const falsch = p.nachricht({ art: 'werte', zug: 'a', generation: 1, ab_ms: 0, bilder: [[1, 1]] }, 0);
  assert.equal(falsch.ok, false);
});

test('mehr Bilder als die Grenze je Zug werden abgelehnt', () => {
  const p = neu();
  p.nachricht({ art: 'zug', zug: 'a', generation: 1, namen: ['jawOpen'], bildrate: 120 }, 0);
  const spaet = ((grenzen.steuerung.bilderJeZugMax - 1) * 1000) / 120;
  const a = p.nachricht({ art: 'werte', zug: 'a', generation: 1, ab_ms: spaet, bilder: [[0], [0], [0]] }, 0);
  assert.equal(a.ok, false);
});

test('die Beispiele des Formats: gueltige werden angenommen, ungueltige mit Grund abgelehnt', () => {
  const p = neu();
  beispiele.gueltig.forEach((m, i) => assert.equal(p.nachricht(m, i * 10).ok, true, JSON.stringify(m)));
  for (const { nachricht, grund } of beispiele.ungueltig) {
    const a = p.nachricht(nachricht, 0);
    assert.equal(a.ok, false, `${grund}: ${JSON.stringify(nachricht)}`);
    assert.equal(typeof a.grund, 'string');
    assert.equal(pruefeNachricht(nachricht, grenzen), a.grund);
  }
  for (const unsinn of [null, 7, 'zug', [], undefined]) assert.equal(p.nachricht(unsinn, 0).ok, false);
  assert.ok(beispiele.gueltig.some((m) => m.art === 'halt'));
  assert.deepEqual([...new Set(beispiele.gueltig.map((m) => m.art))].sort(), Object.keys(NACHRICHTEN).sort(), 'jede Art kommt in den Beispielen vor');
});
