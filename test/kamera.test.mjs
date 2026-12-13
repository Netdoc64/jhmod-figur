// Kamera der Figur: folgt dem Gespraech, faehrt ohne Ruck, pendelt nicht, steht bei verringerter Bewegung.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { erzeugeKamera } from '../zeichner/kamera.mjs';
import { erzeugePose } from '../zeichner/pose.mjs';
import { MASSE } from '../zeichner/gesicht.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const kamera = lies('daten/kamera.json');
const koerper = lies('daten/koerper.json');
const stimmungen = lies('daten/stimmungen.json');
const grenzen = lies('daten/zeichner-grenzen.json');
const NAME = /^[a-z][a-z0-9_]{0,31}$/;

const E = kamera.einstellungen;
const nahe = (a, b, toleranz = 0.01) => assert.ok(Math.abs(a - b) <= toleranz, `${a} statt ${b}`);
const lage = (haltung = 'ruhe', mehr = {}) => ({ haltung, sprechend: false, verringern: false, ...mehr });

/** Laesst die Kamera laufen; `sieh` bekommt jedes Bild. Liefert eine Kopie des letzten. */
function laufen(k, von, bis, was, sieh = () => {}, schritt = 16) {
  let b;
  for (let t = von; t <= bis; t += schritt) {
    b = k.bild(t, t === von ? 0 : schritt, was);
    sieh(b, t);
  }
  return { ...b };
}

test('Daten: Einstellungen mit Namen in der Form des Vertrags; Ruhe und Gespraech gibt es', () => {
  for (const [name, e] of Object.entries(E)) {
    assert.match(name, NAME);
    assert.ok(e.titel && e.halb > 0 && Number.isFinite(e.mitte_y), name);
  }
  assert.ok(E[kamera.ruhe]);
  for (const [haltung, name] of Object.entries(kamera.haltungen)) {
    assert.ok(stimmungen.haltungen[haltung], `${haltung} ist keine Haltung`);
    assert.ok(E[name], `${name} ist keine Einstellung`);
    assert.ok(E[name].halb < E[kamera.ruhe].halb, 'im Gespraech ist die Kamera naeher als in Ruhe');
  }
  assert.ok(kamera.haltungen.sprechen, 'wer spricht, hat eine Einstellung');
  assert.ok(kamera.fahrt_ms >= 200 && kamera.zurueck_nach_ms >= kamera.fahrt_ms && kamera.abstand > 1);
});

test('In Ruhe steht die ganze Figur im Bild: vom Leuchtring bis zum Boden', () => {
  const e = E[kamera.ruhe];
  assert.ok(e.mitte_y + e.halb > MASSE.ringY + 0.1, 'der Leuchtring ist im Bild');
  assert.ok(e.mitte_y - e.halb < koerper.masse.boden_y - 0.1, 'der Boden ist im Bild');
  for (const andere of Object.values(E)) assert.ok(andere.halb <= e.halb, 'keine Einstellung ist weiter als die Ruhe');
  // Im Gespraech sind Kopf und Haende im Bild.
  const g = E[kamera.haltungen.sprechen];
  assert.ok(g.mitte_y + g.halb > MASSE.ringY && g.mitte_y - g.halb < koerper.masse.schulter[1] + koerper.haltungen.sprechen.links[1]);
});

test('der erste Blick steht schon in der Einstellung: keine Fahrt aus dem Nichts', () => {
  const k = erzeugeKamera(kamera);
  const b = k.bild(0, 0, lage());
  assert.equal(b.einstellung, kamera.ruhe);
  assert.equal(b.halb, E[kamera.ruhe].halb);
  assert.equal(b.mitteY, E[kamera.ruhe].mitte_y);
  assert.equal(b.faehrt, false);
  nahe(b.abstand, b.halb * kamera.abstand, 1e-9);
});

test('beginnt ein Gespraech, faehrt die Kamera sofort naeher: ohne Ruck, ohne ueber das Ziel zu schiessen', () => {
  for (const haltung of Object.keys(kamera.haltungen)) {
    const k = erzeugeKamera(kamera);
    k.bild(0, 0, lage());
    const ziel = E[kamera.haltungen[haltung]];
    let vorher = E[kamera.ruhe].halb;
    let schritt = 0;
    const b = laufen(k, 16, kamera.fahrt_ms, lage(haltung), (x) => {
      assert.ok(x.halb <= vorher + 1e-9, 'die Fahrt kehrt nie um');
      assert.ok(x.halb >= ziel.halb - 1e-9, 'nie naeher als das Ziel');
      schritt = Math.max(schritt, vorher - x.halb);
      vorher = x.halb;
    });
    assert.equal(b.einstellung, kamera.haltungen[haltung]);
    const strecke = E[kamera.ruhe].halb - ziel.halb;
    nahe(b.halb, ziel.halb, strecke * 0.02);
    assert.ok(schritt < strecke * 0.05, `groesster Schritt je Bild ${schritt}`);
    // Der erste Schritt ist klein: die Fahrt setzt weich an.
    const neu = erzeugeKamera(kamera);
    neu.bild(0, 0, lage());
    assert.ok(E[kamera.ruhe].halb - neu.bild(16, 16, lage(haltung)).halb < strecke * 0.005);
  }
});

test('wer spricht, ist im Gespraech, gleich welche Haltung gemeldet ist', () => {
  const k = erzeugeKamera(kamera);
  k.bild(0, 0, lage());
  assert.equal(laufen(k, 16, 3000, lage('ruhe', { sprechend: true })).einstellung, kamera.haltungen.sprechen);
});

test('zurueck faehrt die Kamera erst nach der Frist: zwischen zwei Saetzen pendelt nichts', () => {
  const k = erzeugeKamera(kamera);
  k.bild(0, 0, lage());
  const nah = laufen(k, 16, 4000, lage('sprechen'));
  // Kurze Ruhe zwischen zwei Saetzen, dann geht es weiter.
  let t = 4016;
  const pause = kamera.zurueck_nach_ms - 200;
  laufen(k, t, t + pause, lage(), (b) => nahe(b.halb, nah.halb, 0.02));
  t += pause + 16;
  laufen(k, t, t + 2000, lage('zuhoeren'), (b) => nahe(b.halb, E.gespraech.halb, 0.02));
  t += 2016;
  // Jetzt bleibt es ruhig: nach der Frist faehrt sie zurueck und kommt an.
  laufen(k, t, t + kamera.zurueck_nach_ms - 100, lage(), (b) => assert.equal(b.einstellung, 'gespraech'));
  const weit = laufen(k, t + kamera.zurueck_nach_ms, t + kamera.zurueck_nach_ms + kamera.fahrt_ms * 1.5, lage());
  assert.equal(weit.einstellung, kamera.ruhe);
  nahe(weit.halb, E[kamera.ruhe].halb, 0.02);
  assert.equal(weit.faehrt, false);
});

test('Bewegung verringern: keine Fahrt, die Einstellung wechselt in einem Bild', () => {
  const k = erzeugeKamera(kamera);
  k.bild(0, 0, lage('ruhe', { verringern: true }));
  const b = k.bild(16, 16, lage('sprechen', { verringern: true }));
  assert.equal(b.halb, E.gespraech.halb);
  assert.equal(b.mitteY, E.gespraech.mitte_y);
  assert.equal(b.faehrt, false);
});

test('Folgen ist abschaltbar: dann steht die Kamera in der genannten Einstellung; Unbekanntes wird die Ruhe', () => {
  const k = erzeugeKamera(kamera);
  k.bild(0, 0, lage());
  k.setze({ folgen: false, einstellung: 'nah' });
  const b = laufen(k, 16, 4000, lage('ruhe'));
  assert.equal(b.einstellung, 'nah');
  nahe(b.halb, E.nah.halb);
  // Ein Gespraech bewegt sie jetzt nicht.
  laufen(k, 4016, 8000, lage('sprechen', { sprechend: true }), (x) => nahe(x.halb, E.nah.halb));
  // Weiter weg geht es ohne Frist, wenn es so bestellt ist.
  k.setze({ folgen: false, einstellung: 'gibt_es_nicht' });
  assert.equal(k.bild(8016, 16, lage()).einstellung, kamera.ruhe);
  assert.deepEqual(k.stand(), { folgen: false, einstellung: kamera.ruhe });
  // Wieder folgen: ohne Angabe bleibt die feste Einstellung gemerkt, gilt aber nicht.
  k.setze({ folgen: true });
  assert.equal(laufen(k, 8032, 12000, lage('denken')).einstellung, kamera.haltungen.denken);
});

test('ein langer Zeitschritt (verdecktes Fenster) wirft die Kamera nicht aus der Bahn', () => {
  const k = erzeugeKamera(kamera);
  k.bild(0, 0, lage());
  k.bild(16, 16, lage('sprechen'));
  const b = k.bild(60016, 60000, lage('sprechen'));
  nahe(b.halb, E.gespraech.halb, 1e-6);
  assert.ok(Number.isFinite(b.mitteY));
});

test('im Ablauf: die Nachricht kamera stellt um, die Haltung zieht die Kamera mit, Pause haelt sie an', () => {
  const p = erzeugePose({ stimmungen, grenzen, koerper, kamera, zufall: () => 0.5 });
  assert.equal(p.bild(0).kamera.einstellung, kamera.ruhe);
  p.nachricht({ art: 'haltung', name: 'zuhoeren' }, 0);
  let b;
  for (let t = 16; t <= 3000; t += 16) b = p.bild(t);
  assert.equal(b.kamera.einstellung, 'gespraech');
  nahe(b.kamera.halb, E.gespraech.halb, 0.02);
  assert.deepEqual(p.stand().kamera, { folgen: true, einstellung: 'gespraech' });
  p.nachricht({ art: 'pause', an: true }, 3000);
  p.nachricht({ art: 'kamera', folgen: false, einstellung: 'nah' }, 3000);
  nahe(p.bild(50000).kamera.halb, E.gespraech.halb, 0.02);
  p.nachricht({ art: 'pause', an: false }, 50000);
  for (let t = 50000; t <= 54000; t += 16) b = p.bild(t);
  nahe(b.kamera.halb, E.nah.halb, 0.02);
  assert.equal(p.nachricht({ art: 'kamera', folgen: 'ja' }, 0).ok, false);
  assert.equal(p.nachricht({ art: 'kamera', folgen: true, zoom: 2 }, 0).ok, false);
});
