// Detailstufen: Wahl nach Bildpunkten des Gesichts, Wechsel ohne Flackern an der Schwelle, Last, Akku, Budget.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { erzeugeDetail, flaecheImBudget, flaechenBytes } from '../zeichner/detail.mjs';
import { GESICHTSWERTE } from '../zeichner/pose.mjs';
import { MASSE } from '../zeichner/gesicht.mjs';
import { WGSL } from '../zeichner/raum.mjs';
import { starteZeichner } from '../zeichner/zeichner.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const daten = lies('daten/detailstufen.json');
const kamera = lies('daten/kamera.json');
const koerper = lies('daten/koerper.json');
const stimmungen = lies('daten/stimmungen.json');
const grenzen = lies('daten/zeichner-grenzen.json');
const figur = lies('figuren/funke/figur.json');
const gesichtswerte = lies('format/gesichtswerte.json');
const NAME = /^[a-z][a-z0-9_]{0,31}$/;

const folge = daten.reihenfolge;
const S = daten.stufen;
const neu = () => erzeugeDetail(daten, GESICHTSWERTE);
const wert = (maske, name) => maske[GESICHTSWERTE.indexOf(name)];
/** Ruft die Wahl ueber eine Zeit mit einer Gesichtsgroesse je Zeitpunkt; zaehlt die Wechsel. */
function laufen(d, von, bis, px, akku = false, schritt = 16) {
  let wechsel = 0;
  let vorher = null;
  let b;
  for (let t = von; t <= bis; t += schritt) {
    b = d.bild(t, t === von ? 0 : schritt, typeof px === 'function' ? px(t) : px, akku);
    if (vorher !== null && b.stufe !== vorher) wechsel += 1;
    vorher = b.stufe;
  }
  return { stufe: b.stufe, wechsel, bild: b };
}

test('Daten: Stufen von grob nach fein, Schwellen steigen, die groebste gilt immer', () => {
  assert.deepEqual([...folge].sort(), Object.keys(S).sort());
  assert.equal(S[folge[0]].ab_px, 0, 'die groebste Stufe hat keine Schwelle');
  folge.forEach((name, i) => {
    const s = S[name];
    assert.match(name, NAME);
    assert.ok(s.titel && s.bildrate >= 10 && s.bildrate <= 120 && s.fein >= 0 && s.fein <= 1, name);
    assert.ok(Array.isArray(s.werte) && s.werte.length > 0);
    for (const v of s.werte) assert.ok(v === '*' || GESICHTSWERTE.some((n) => n.startsWith(v)), `${name}: ${v} trifft keinen Gesichtswert`);
    if (i) {
      const grob = S[folge[i - 1]];
      assert.ok(s.ab_px > grob.ab_px, 'Schwellen steigen');
      assert.ok(s.bildrate >= grob.bildrate && s.schritte >= grob.schritte && s.fein >= grob.fein, 'feiner heisst nie weniger');
      // Der Abstand an der Schwelle trennt die Stufen: sonst laege die Schwelle nach oben unter der nach unten.
      assert.ok(s.ab_px * (1 - daten.abstand) > grob.ab_px * (1 + daten.abstand));
    }
  });
  assert.deepEqual(S[folge.at(-1)].werte, ['*'], 'die feinste Stufe zeigt alle Werte');
  assert.ok(daten.abstand > 0.02 && daten.abstand < 0.5 && daten.mindestdauer_ms >= 100 && daten.ueberblenden_ms >= 0);
  const l = daten.last;
  assert.ok(l.tief_anteil < l.hoch_anteil && l.hoch_anteil <= 1 && l.rauf_nach_ms > l.runter_nach_ms && l.abzugMax >= 1);
  assert.ok(daten.akku.abzug >= 1);
});

test('Daten: die Tastschritte jeder Stufe passen in die Schleife des Zeichenprogramms', () => {
  const grenze = Number(/for \(var i = 0; i < (\d+); i\+\+\) \{\s*if \(f32\(i\) >= u\.mass\.y\)/.exec(WGSL)[1]);
  for (const [name, s] of Object.entries(S)) assert.ok(s.schritte >= 16 && s.schritte <= grenze, name);
});

test('Daten: die groebste Stufe zeigt Mund auf und zu, Blinzeln und grobe Stimmung', () => {
  const b = neu().bild(0, 0, 10).maske;
  for (const n of ['jawOpen', 'mouthClose', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthFrownRight']) assert.equal(wert(b, n), 1, n);
  for (const n of ['cheekPuff', 'noseSneerLeft', 'eyeLookUpLeft', 'mouthPucker']) assert.equal(wert(b, n), 0, n);
  const mittel = neu().bild(0, 0, S.mittel.ab_px + 1).maske;
  for (const n of ['mouthPucker', 'eyeLookUpLeft', 'browOuterUpLeft', 'jawOpen']) assert.equal(wert(mittel, n), 1, n);
  assert.equal(wert(mittel, 'cheekPuff'), 0);
  assert.ok(neu().bild(0, 0, 100000).maske.every((x) => x === 1));
});

test('entscheidend sind Bildpunkte des Gesichts, nicht der Zoom', () => {
  // Dieselbe Einstellung der Kamera, zwei Fenster: klein ist grob, gross ist fein.
  const gesicht = (flaecheHoch, einstellung) => (flaecheHoch * 2 * MASSE.kopf[1]) / (2 * kamera.einstellungen[einstellung].halb);
  assert.equal(neu().bild(0, 0, gesicht(200, 'nah')).stufe, 'ganz', 'Nahansicht im kleinen Fenster');
  assert.equal(neu().bild(0, 0, gesicht(2160 * 1.5, 'ganz')).stufe, 'nah', 'ganze Figur auf einem grossen Bildschirm mit Skalierung');
  assert.equal(neu().bild(0, 0, gesicht(900, 'gespraech')).stufe, neu().bild(0, 0, gesicht(900 * (kamera.einstellungen.nah.halb / kamera.einstellungen.gespraech.halb), 'nah')).stufe);
  for (const px of [0, 1, 159, 160, 319, 320, 5000]) {
    const erwartet = px >= S.nah.ab_px ? 'nah' : px >= S.mittel.ab_px ? 'mittel' : 'ganz';
    assert.equal(neu().bild(0, 0, px).stufe, erwartet, `${px} Bildpunkte`);
  }
});

test('an der Schwelle flackert nichts: Zittern um die Schwelle wechselt die Stufe nie', () => {
  for (const name of folge.slice(1)) {
    const schwelle = S[name].ab_px;
    for (const start of [schwelle * 0.99, schwelle * 1.01]) {
      const d = neu();
      const erste = d.bild(0, 0, start).stufe;
      // Zehn Sekunden lang springt die Groesse in jedem Bild um die Schwelle, knapp innerhalb des Abstands.
      const zittern = (t) => schwelle * (1 + (Math.round(t / 16) % 2 ? 1 : -1) * daten.abstand * 0.9);
      const e = laufen(d, 16, 10000, zittern);
      assert.equal(e.wechsel, 0, `${name} ab ${start}`);
      assert.equal(e.stufe, erste);
    }
  }
});

test('eine Kamerafahrt ueber die Schwelle wechselt genau einmal, hin wie zurueck', () => {
  const d = neu();
  const von = S.mittel.ab_px * 0.5;
  const bis = S.mittel.ab_px * 1.5;
  d.bild(0, 0, von);
  const hin = laufen(d, 16, 3000, (t) => von + ((bis - von) * Math.min(t, 1400)) / 1400);
  assert.equal(hin.wechsel, 1);
  assert.equal(hin.stufe, 'mittel');
  const her = laufen(d, 3016, 6000, (t) => bis - ((bis - von) * Math.min(t - 3016, 1400)) / 1400);
  assert.equal(her.wechsel, 1);
  assert.equal(her.stufe, 'ganz');
  // Hinauf erst ueber der Schwelle plus Abstand, herunter erst unter der Schwelle minus Abstand.
  const e = neu();
  e.bild(0, 0, 10);
  assert.equal(laufen(e, 16, 3000, S.mittel.ab_px * (1 + daten.abstand) - 1).stufe, 'ganz');
  assert.equal(laufen(e, 3016, 6000, S.mittel.ab_px * (1 + daten.abstand) + 1).stufe, 'mittel');
  assert.equal(laufen(e, 6016, 9000, S.mittel.ab_px * (1 - daten.abstand) + 1).stufe, 'mittel');
  assert.equal(laufen(e, 9016, 12000, S.mittel.ab_px * (1 - daten.abstand) - 1).stufe, 'ganz');
});

test('nie zweimal kurz hintereinander: nach einem Wechsel gilt die Mindestdauer', () => {
  const d = neu();
  d.bild(0, 0, 10);
  const t = daten.mindestdauer_ms + 16;
  assert.equal(d.bild(t, 16, 5000).stufe, 'nah');
  assert.equal(d.bild(t + 16, 16, 10).stufe, 'nah', 'gleich danach bleibt die Stufe');
  assert.equal(d.bild(t + daten.mindestdauer_ms - 16, 16, 10).stufe, 'nah');
  assert.equal(d.bild(t + daten.mindestdauer_ms + 16, 16, 10).stufe, 'ganz');
});

test('was eine Stufe nicht zeigt, blendet aus, statt zu springen', () => {
  const d = neu();
  d.bild(0, 0, 5000);
  let vorher = 1;
  let groesster = 0;
  let b;
  for (let t = daten.mindestdauer_ms + 16; t <= daten.mindestdauer_ms + 2000; t += 16) {
    b = d.bild(t, 16, 10);
    const x = wert(b.maske, 'cheekPuff');
    assert.ok(x <= vorher + 1e-9, 'der Wert faellt nur');
    groesster = Math.max(groesster, vorher - x);
    vorher = x;
  }
  assert.ok(groesster < 0.25, `groesster Schritt je Bild ${groesster}`);
  assert.ok(vorher < 0.001 && b.fein < 0.001);
  assert.equal(wert(b.maske, 'jawOpen'), 1, 'was bleibt, bleibt ganz');
  // Das erste Bild steht schon in seiner Stufe: nichts blendet aus dem Nichts ein.
  assert.equal(neu().bild(0, 0, 5000).fein, S.nah.fein);
});

test('Last: dauert das Bild zu lange, geht es eine Stufe herunter, nie unter die groebste, und spaeter wieder hinauf', () => {
  const d = neu();
  const l = daten.last;
  assert.equal(d.bild(0, 0, 5000).stufe, 'nah');
  const zuLang = (1000 / S.nah.bildrate) * l.hoch_anteil + 1;
  let t = 0;
  // Kurze Spitzen zaehlen nicht.
  for (; t < l.runter_nach_ms - 1000; t += 1000) d.last(zuLang, t);
  d.last(1, t);
  assert.equal(d.bild(t, 16, 5000).stufe, 'nah');
  // Anhaltende Last: eine Stufe je Frist.
  const ab = t + 1000;
  for (t = ab; t <= ab + l.runter_nach_ms; t += 1000) d.last(zuLang, t);
  assert.equal(d.bild(t, 16, 5000).stufe, 'mittel');
  assert.equal(d.bild(t, 16, 5000).abzug, 1);
  for (let i = 0; i < 60; i++, t += 1000) {
    d.last(1000, t);
    d.bild(t, 16, 5000);
  }
  assert.equal(d.bild(t, 16, 5000).stufe, folge[Math.max(0, folge.length - 1 - l.abzugMax)]);
  assert.ok(d.stand().abzug <= l.abzugMax);
  // Ist die groebste Stufe erreicht, waechst der Abzug nicht weiter.
  const klein = neu();
  klein.bild(0, 0, 10);
  for (let i = 0; i < 30; i++) klein.last(1000, i * 1000);
  assert.equal(klein.stand().abzug, 0);
  // Erholung: erst nach der langen Frist, eine Stufe je Frist.
  const frei = t;
  for (; t < frei + l.rauf_nach_ms; t += 1000) d.last(0.1, t);
  assert.equal(d.stand().abzug, l.abzugMax);
  d.last(0.1, t);
  assert.equal(d.stand().abzug, l.abzugMax - 1);
});

test('Akku: eine Stufe herunter, am Netz wieder hinauf', () => {
  const d = neu();
  assert.equal(d.bild(0, 0, 5000, false).stufe, 'nah');
  const akku = d.bild(16, 16, 5000, true);
  assert.equal(akku.stufe, folge[folge.length - 1 - daten.akku.abzug]);
  assert.equal(akku.bildrate, S[akku.stufe].bildrate);
  assert.equal(d.bild(32, 16, 5000, false).stufe, 'nah');
  assert.equal(neu().bild(0, 0, 10, true).stufe, folge[0], 'nie unter die groebste');
});

test('Budget: die Zeichenflaeche bleibt unter dem Deckel der Figur und behaelt ihr Seitenverhaeltnis', () => {
  const b = daten.budget;
  assert.ok(b.flaeche_MiB >= 8 && b.puffer >= 1 && b.bytesJeBildpunkt >= 4);
  assert.deepEqual(flaecheImBudget(640.4, 480.6, b), [640, 481]);
  assert.deepEqual(flaecheImBudget(0, -3, b), [1, 1]);
  const [breit, hoch] = flaecheImBudget(7680, 4320, b);
  assert.ok(flaechenBytes(breit, hoch, b) <= b.flaeche_MiB * 1024 * 1024);
  assert.ok(flaechenBytes(breit + 16, hoch + 9, b) > b.flaeche_MiB * 1024 * 1024, 'nicht kleiner als noetig');
  assert.ok(Math.abs(breit / hoch - 16 / 9) < 0.01);
  // Ein voller 4K-Bildschirm passt ohne Verkleinern.
  assert.deepEqual(flaecheImBudget(3840, 2160, b), [3840, 2160]);
});

// Eine Zeichenflaeche, die alles annimmt und nichts zeichnet.
function flaecheOhneBild(breite, hoehe) {
  const nichts = new Proxy(function () {}, { get: () => nichts, apply: () => nichts, set: () => true });
  return { width: breite, height: hoehe, getContext: (art) => (art === '2d' ? nichts : null) };
}

test('der Zeichner haelt die Bildrate der Detailstufe, meldet Stufe und Gesichtsgroesse, und die Bildqualitaet deckelt', async () => {
  let jetzt = 0;
  let naechstes = null;
  const meldungen = [];
  const z = await starteZeichner({
    neueFlaeche: () => flaecheOhneBild(400, 400),
    figur, stimmungen, grenzen, koerper, kamera, detailstufen: daten, mundVorsilben: gesichtswerte.mundVorsilben,
    melde: (m) => meldungen.push(m), nur: 'flach', uhr: () => jetzt, naechstesBild: (f) => { naechstes = f; }, zufall: () => 0.5,
  });
  // Die Uhr laeuft wie ein Bildschirm mit 120 Bildern je Sekunde.
  const sekunden = (n) => { for (let i = 0; i < n * 120; i++) { jetzt += 1000 / 120; const f = naechstes; naechstes = null; f?.(); } };
  const letzte = () => meldungen.filter((m) => m.art === 'messung').at(-1);

  sekunden(3);
  // Ruhe in kleinem Fenster: ganze Figur, groebste Stufe.
  assert.equal(letzte().detail, 'ganz');
  assert.equal(letzte().einstellung, kamera.ruhe);
  assert.ok(Math.abs(letzte().bilder - S.ganz.bildrate) <= 1, `${letzte().bilder} Bilder`);
  assert.equal(letzte().gesicht_px, Math.round((400 * 2 * MASSE.kopf[1]) / (2 * kamera.einstellungen[kamera.ruhe].halb)));
  assert.deepEqual(letzte().flaeche, [400, 400]);

  // Grosses Fenster, Kamera nah: feinste Stufe mit ihrer Bildrate.
  z.groesse(1600, 1600);
  z.nachricht({ art: 'kamera', folgen: false, einstellung: 'nah' });
  sekunden(4);
  assert.equal(letzte().detail, 'nah');
  assert.ok(Math.abs(letzte().bilder - S.nah.bildrate) <= 1, `${letzte().bilder} Bilder`);
  assert.equal(z.stand().detail.stufe, 'nah');

  // Auf Akku: eine Stufe herunter.
  z.nachricht({ art: 'strom', akku: true });
  sekunden(2);
  assert.equal(letzte().detail, 'mittel');
  assert.equal(letzte().abzug, 1);
  z.nachricht({ art: 'strom', akku: false });

  // Die gewaehlte Bildqualitaet deckelt die Bildrate der Detailstufe.
  z.nachricht({ art: 'stufe', name: 'ersatz' });
  sekunden(2);
  assert.ok(Math.abs(letzte().bilder - grenzen.stufen.ersatz.bildrate) <= 1, `${letzte().bilder} Bilder`);

  // Pause: kein Bild mehr.
  const vorher = meldungen.length;
  z.nachricht({ art: 'pause', an: true });
  sekunden(2);
  assert.equal(meldungen.length, vorher);
  z.ende();
});

test('ohne die Daten der ganzen Figur startet der Zeichner nicht', async () => {
  await assert.rejects(starteZeichner({ neueFlaeche: () => flaecheOhneBild(10, 10), figur, stimmungen, grenzen, nur: 'flach' }), /koerper, kamera und detailstufen/);
});
