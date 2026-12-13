// Dieses Repo ist oeffentlich: es nennt nur das oeffentliche SDK, keinen bestimmten Host, keinen Rechner und keine
// Adresse ausser den erlaubten. Es enthaelt keine Modelle und keine Programme. Die Regeln stehen in
// daten/sperrliste.json.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { summe, woerter } from '../werkzeuge/sperrwort.mjs';

const wurzel = fileURLToPath(new URL('../', import.meta.url));
const liste = JSON.parse(readFileSync(join(wurzel, 'daten', 'sperrliste.json'), 'utf8'));
const AUSSEN_VOR = new Set(['.git', 'target', 'node_modules', '.cargo']);

function dateien(ordner = wurzel) {
  return readdirSync(ordner, { withFileTypes: true }).flatMap((e) => {
    if (AUSSEN_VOR.has(e.name)) return [];
    const pfad = join(ordner, e.name);
    return e.isDirectory() ? dateien(pfad) : [pfad];
  });
}

const alle = dateien();
const kurz = (p) => relative(wurzel, p).replaceAll('\\', '/');

test('keine gesperrten Dateiarten, keine grossen Dateien', () => {
  assert.ok(alle.length > 20, 'das Repo wurde gelesen');
  for (const p of alle) {
    assert.ok(!liste.dateiendungen.includes(extname(p).toLowerCase()), `${kurz(p)}: Dateiart gesperrt`);
    assert.ok(statSync(p).size <= liste.dateiMax_kb * 1024, `${kurz(p)}: groesser als ${liste.dateiMax_kb} KB`);
  }
});

test('kein gesperrtes Wort und kein gesperrtes Muster', () => {
  const gesperrt = new Set(liste.woerter);
  const muster = liste.muster.map((m) => new RegExp(m, 'i'));
  const funde = [];
  for (const p of alle) {
    const name = kurz(p);
    // Lizenztexte sind fremder, fester Wortlaut; Cargo.lock nennt nur Pakete und ihre Quellen.
    if (/^LICENSE-|^Cargo\.lock$/.test(name)) continue;
    const text = `${name}\n${readFileSync(p, 'utf8')}`;
    assert.ok(!text.includes(String.fromCharCode(0xfffd)), `${name}: kein UTF-8-Text`);
    text.split('\n').forEach((zeile, i) => {
      const w = woerter(zeile);
      w.forEach((wort, j) => {
        if (gesperrt.has(summe(wort))) funde.push(`${name}:${i}: gesperrtes Wort (${wort.length} Zeichen)`);
        if (j && gesperrt.has(summe(`${w[j - 1]} ${wort}`))) funde.push(`${name}:${i}: gesperrtes Wortpaar`);
      });
      // Die Liste selbst nennt die Muster.
      if (name !== 'daten/sperrliste.json') for (const m of muster) if (m.test(zeile)) funde.push(`${name}:${i}: Muster ${m.source}`);
    });
  }
  assert.deepEqual(funde, []);
});

test('die Pruefung findet, was sie finden soll', () => {
  assert.ok(liste.woerter.length >= 30);
  assert.ok(liste.woerter.every((s) => /^[0-9a-f]{24}$/.test(s)));
  assert.deepEqual(woerter('Der Host (ein Programm) – z. B. so'), ['der', 'host', 'ein', 'programm', 'z', 'b', 'so']);
  assert.notEqual(summe('host'), summe('host', 'anderes-salz'));
  // Ein gesperrtes Wort, hier aus zwei Teilen gesetzt, damit es nicht im Repo steht.
  assert.ok(liste.woerter.includes(summe(['chr', 'ome'].join(''))));
  assert.ok(!liste.woerter.includes(summe('host')));
  const adresse = new RegExp(liste.muster.at(-1), 'i');
  assert.ok(adresse.test(['siehe https:', '', 'example.org', 'x'].join('/')), 'eine fremde Adresse faellt auf');
  assert.ok(!adresse.test('https://github.com/Netdoc64/jhmod-sdk'));
  assert.ok(!adresse.test('http://127.0.0.1:8750/'));
});
