// Koerper der Figur: Gelenkpunkte, Ruhe- und Sprechbewegungen, Haltungen und die Gesten am ganzen Koerper.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drehung, erzeugeKoerper, koerperform, ruhelage, spur } from '../zeichner/koerper.mjs';
import { erzeugePose } from '../zeichner/pose.mjs';
import { MASSE } from '../zeichner/gesicht.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const koerper = lies('daten/koerper.json');
const kamera = lies('daten/kamera.json');
const stimmungen = lies('daten/stimmungen.json');
const grenzen = lies('daten/zeichner-grenzen.json');
const NAME = /^[a-z][a-z0-9_]{0,31}$/;

const gerade = { nick: 0, dreh: 0, neig: 0 };
const nahe = (a, b, toleranz = 0.001) => assert.ok(Math.abs(a - b) <= toleranz, `${a} statt ${b}`);
const weg = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lage = (mehr = {}) => ({ haltung: 'ruhe', verringern: false, sprechen: 0, kiefer: 0, geste: null, ...mehr });
const form = (haltung, kopf = gerade) => koerperform(haltung, kopf, koerper, MASSE, {});

/** Laesst den Koerper laufen und gibt jede Haltung an `sieh`. */
function laufen(k, von, bis, was, sieh = () => {}, schritt = 16) {
  let h;
  for (let t = von; t <= bis; t += schritt) {
    h = k.bild(t, t === von ? 0 : schritt, typeof was === 'function' ? was(t) : was);
    sieh(h, t);
  }
  return h;
}

test('Drehung: nick neigt nach vorn, neig zur Schulter, und nichts wird verzerrt', () => {
  const vor = drehung(90, 0, 0);
  nahe(vor[5], -1); // Zeile y, Spalte z
  nahe(vor[7], 1); // oben (0,1,0) zeigt nach vorn (z)
  const seit = drehung(0, 0, 90);
  nahe(seit[1], -1); // oben zeigt nach -x: im Bild nach links
  const m = drehung(12, -20, 7);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const punkt = m[i * 3] * m[j * 3] + m[i * 3 + 1] * m[j * 3 + 1] + m[i * 3 + 2] * m[j * 3 + 2];
      nahe(punkt, i === j ? 1 : 0, 1e-6);
    }
  }
});

test('Masse: der Koerper haengt am Kopf, steht ueber dem Boden und hat Herkunft und Lizenz', () => {
  const m = koerper.masse;
  assert.ok(koerper.herkunft && koerper.lizenz);
  assert.ok(MASSE.halsR > 0 && MASSE.schulter.length === 3, 'Hals und Schulterguertel sind Masse des Zeichners');
  assert.ok(m.hals.unten[1] < -MASSE.nacken && m.brust.ort[1] < m.hals.unten[1] && m.huefte.ort[1] < m.brust.ort[1]);
  assert.ok(m.schweif.ort[1] < m.huefte.ort[1] && m.boden_y < m.schweif.ort[1] - m.schweif.r, 'der Schweif schwebt ueber dem Boden');
  assert.ok(m.flach > 0.3 && m.flach <= 1);
  assert.ok(m.oberarm > 0 && m.unterarm > 0 && m.arm_r.length === 3 && m.arm_r.every((r) => r > 0) && m.hand_r > 0);
  assert.ok(Math.hypot(...m.ellbogen) > 0.1);
});

test('Ruhe: die Figur steht gerade und ist links wie rechts gleich', () => {
  const k = form(ruhelage(koerper));
  const [links, rechts] = k.arme;
  assert.ok(links.schulter[0] > 0 && rechts.schulter[0] < 0, 'Index 0 ist die linke Seite der Figur, im Bild rechts');
  for (const teil of ['schulter', 'ellbogen', 'hand']) {
    nahe(links[teil][0], -rechts[teil][0]);
    nahe(links[teil][1], rechts[teil][1]);
    nahe(links[teil][2], rechts[teil][2]);
  }
  assert.ok(links.hand[1] < links.ellbogen[1] && links.ellbogen[1] < links.schulter[1], 'die Arme haengen');
  assert.ok(links.ellbogen[2] < links.schulter[2], 'der Ellbogen weicht nach hinten aus, nicht in den Rumpf');
  nahe(k.nacken[0], 0);
  nahe(k.nacken[1], -MASSE.nacken);
  nahe(k.nacken[2], 0);
  nahe(k.kopfmitte[1], 0);
});

test('Arme: Ober- und Unterarm behalten in jeder Haltung und jeder Geste ihre Laenge', () => {
  const m = koerper.masse;
  for (const haltung of Object.keys(koerper.haltungen)) {
    for (const geste of [null, ...Object.keys(koerper.gesten)]) {
      const k = erzeugeKoerper(koerper);
      const dauer = geste ? stimmungen.gesten[geste].dauer_ms : 1000;
      laufen(k, 0, dauer, (t) => lage({ haltung, sprechen: 1, kiefer: 0.7, geste: geste ? { name: geste, anteil: t / dauer } : null }), (h) => {
        const f = form(h);
        for (const arm of f.arme) {
          nahe(weg(arm.schulter, arm.ellbogen), m.oberarm, 1e-4);
          nahe(weg(arm.ellbogen, arm.hand), m.unterarm, 1e-4);
          for (const p of [arm.schulter, arm.ellbogen, arm.hand]) assert.ok(p.every(Number.isFinite), `${haltung}/${geste}`);
        }
      });
    }
  }
});

test('Arme: ein Ziel ausser Reichweite streckt den Arm, ein Ziel in der Schulter knickt ihn, nie Unsinn', () => {
  const m = koerper.masse;
  for (const hand of [[9, 9, 9], [0, 0, 0], [0, -0.0001, 0], [0, -5, 0], [0, 5, 0]]) {
    const h = ruhelage(koerper);
    h.haende = [hand, hand];
    for (const arm of form(h).arme) {
      nahe(weg(arm.schulter, arm.ellbogen), m.oberarm, 1e-4);
      nahe(weg(arm.ellbogen, arm.hand), m.unterarm, 1e-4);
      assert.ok(weg(arm.schulter, arm.hand) <= m.oberarm + m.unterarm);
    }
  }
});

test('der Kasten umschliesst jeden Punkt der Figur mit seinem Radius, auch bei gedrehtem Kopf', () => {
  for (const haltung of Object.keys(koerper.haltungen)) {
    const k = erzeugeKoerper(koerper);
    const h = laufen(k, 0, 3000, lage({ haltung, sprechen: 1, kiefer: 1 }));
    const f = form(h, { nick: 20, dreh: -25, neig: 15 });
    const punkte = [f.brust, f.huefte, f.schweif, f.halsUnten, f.halsOben, ...f.arme.flatMap((a) => [a.schulter, a.ellbogen, a.hand])];
    for (const p of punkte) {
      for (let j = 0; j < 3; j++) {
        assert.ok(p[j] - p[3] >= f.kasten[j] && p[j] + p[3] <= f.kasten[j + 3], `${haltung}: Punkt ausserhalb`);
      }
    }
    // Kopf mit Leuchtring: von der Kopfmitte aus hoechstens Ringhoehe plus Ringbreite.
    const weit = Math.hypot(MASSE.ringY, MASSE.ringR) + 0.05;
    for (let j = 0; j < 3; j++) assert.ok(f.kopfmitte[j] - weit >= f.kasten[j] && f.kopfmitte[j] + weit <= f.kasten[j + 3]);
  }
});

test('der Kopf dreht um den Nacken und bleibt dem Betrachter zugewandt, auch wenn der Rumpf sich neigt', () => {
  const h = ruhelage(koerper);
  h.rumpf = { vor: 8, seit: -5, dreh: 10 };
  const f = form(h, gerade);
  nahe(weg(f.kopfmitte, f.nacken), MASSE.nacken);
  nahe(f.kopfmitte[0], f.nacken[0]);
  assert.deepEqual([...f.kopf], [...drehung(0, 0, 0)]);
  assert.ok(f.nacken[2] > 0, 'neigt sich der Rumpf vor, wandert der Nacken nach vorn');
});

test('Ruhebewegungen: die Figur atmet, verlagert das Gewicht und schwebt, in den Grenzen der Daten', () => {
  const b = koerper.bewegungen;
  const k = erzeugeKoerper(koerper);
  const max = { atem: 0, seit: 0, hub: 0, versatz: 0, brust: [Infinity, -Infinity] };
  laufen(k, 0, 20000, lage(), (h) => {
    max.atem = Math.max(max.atem, Math.abs(h.atem));
    max.seit = Math.max(max.seit, Math.abs(h.rumpf.seit));
    max.hub = Math.max(max.hub, Math.abs(h.versatz[1]));
    max.versatz = Math.max(max.versatz, Math.abs(h.versatz[0]));
    const r = form(h).brust[3];
    max.brust = [Math.min(max.brust[0], r), Math.max(max.brust[1], r)];
  });
  assert.ok(max.atem > 0.95 && max.atem <= 1);
  assert.ok(max.seit > b.gewicht.seit_grad * 0.9 && max.seit <= b.gewicht.seit_grad + 1e-9);
  assert.ok(max.hub > b.schweben.hub * 0.9 && max.hub <= b.schweben.hub + 1e-9);
  assert.ok(max.versatz > 0 && max.versatz <= b.gewicht.versatz + 1e-9);
  assert.ok(max.brust[1] - max.brust[0] > koerper.masse.brust.r * b.atmen.brust * 1.8, 'die Brust hebt und senkt sich');
});

test('Bewegung verringern: kein Wiegen, kein Schweben, kein Takt; nur der halbe Atem bleibt', () => {
  const k = erzeugeKoerper(koerper);
  const ruhe = koerper.haltungen.ruhe;
  let atem = 0;
  laufen(k, 0, 12000, lage({ verringern: true, sprechen: 1, kiefer: 1 }), (h) => {
    for (const x of [h.rumpf.seit, h.versatz[0], h.versatz[1], h.schweif]) assert.equal(Math.abs(x), 0);
    assert.deepEqual(h.haende, [ruhe.links, ruhe.rechts]);
    atem = Math.max(atem, Math.abs(h.atem));
  });
  nahe(atem, koerper.verringert.atmen, 0.01);
});

test('Sprechbewegung: beim Sprechen gehen die Haende im Takt, staerker bei weit offenem Kiefer; ohne Sprechen nicht', () => {
  const hub = (sprechen, kiefer) => {
    const k = erzeugeKoerper(koerper);
    let von = Infinity;
    let bis = -Infinity;
    laufen(k, 0, 8000, lage({ haltung: 'sprechen', sprechen, kiefer }), (h, t) => {
      if (t < 2500) return; // erst die Haltung ankommen lassen
      von = Math.min(von, h.haende[0][1]);
      bis = Math.max(bis, h.haende[0][1]);
    });
    return bis - von;
  };
  const still = hub(0, 0);
  const leise = hub(1, 0.1);
  const laut = hub(1, 0.9);
  assert.ok(still <= koerper.bewegungen.haende.weite * 2 + 1e-9, 'ohne Sprechen nur die kleine Ruhebewegung');
  assert.ok(leise > still * 1.5, `leise ${leise}, still ${still}`);
  assert.ok(laut > leise * 1.5, `laut ${laut}, leise ${leise}`);
  // Die beiden Haende gehen nicht im Gleichschritt.
  const k = erzeugeKoerper(koerper);
  let verschieden = 0;
  laufen(k, 0, 6000, lage({ haltung: 'sprechen', sprechen: 1, kiefer: 0.8 }), (h) => {
    verschieden = Math.max(verschieden, Math.abs(h.haende[0][1] - h.haende[1][1]));
  });
  assert.ok(verschieden > 0.05);
});

test('Haltungen: jede Haltung der Figur hat einen Koerper; der Wechsel springt nicht', () => {
  assert.ok(koerper.haltungen[koerper.ruhehaltung]);
  for (const name of Object.keys(stimmungen.haltungen)) {
    assert.ok(koerper.haltungen[name], `${name} fehlt in daten/koerper.json`);
  }
  for (const [name, h] of Object.entries(koerper.haltungen)) {
    assert.match(name, NAME);
    assert.ok(stimmungen.haltungen[name], `${name} kennt stimmungen.json nicht`);
    for (const w of Object.values(h.rumpf)) assert.ok(Math.abs(w) <= koerper.rumpfMax_grad);
    for (const seite of ['links', 'rechts']) {
      assert.equal(h[seite].length, 3);
      assert.ok(h[seite].every((x) => Math.abs(x) <= koerper.handMax));
      assert.ok(Math.hypot(...h[seite]) <= koerper.masse.oberarm + koerper.masse.unterarm, `${name}: ${seite} ist erreichbar`);
    }
  }
  const k = erzeugeKoerper(koerper);
  laufen(k, 0, 2000, lage({ verringern: true }));
  let vorher = null;
  let sprung = 0;
  const am_ende = laufen(k, 2016, 6000, lage({ haltung: 'denken', verringern: true }), (h) => {
    if (vorher) sprung = Math.max(sprung, weg(h.haende[1], vorher));
    vorher = [...h.haende[1]];
  });
  assert.ok(sprung < 0.25, `groesster Schritt der Hand ${sprung}`);
  nahe(am_ende.haende[1][1], koerper.haltungen.denken.rechts[1], 0.01);
  nahe(am_ende.rumpf.dreh, koerper.haltungen.denken.rumpf.dreh, 0.01);
  // Unbekanntes wird die Ruhe.
  const u = erzeugeKoerper(koerper);
  assert.deepEqual(u.bild(0, 0, lage({ haltung: 'fliegen', verringern: true })).haende[0], koerper.haltungen.ruhe.links);
});

test('Gesten: jede Geste der Figur hat einen Anteil des Koerpers, der in der Ruhelage beginnt und endet', () => {
  assert.deepEqual(Object.keys(koerper.gesten).sort(), Object.keys(stimmungen.gesten).sort());
  for (const [name, g] of Object.entries(koerper.gesten)) {
    for (const teil of ['rumpf', 'links', 'rechts']) {
      const punkte = g[teil];
      assert.ok(punkte.length >= 2, `${name}.${teil}`);
      assert.deepEqual(punkte[0], [0, 0, 0, 0]);
      assert.deepEqual(punkte.at(-1), [1, 0, 0, 0], `${name}.${teil} endet in der Ruhelage`);
      punkte.forEach((p, i) => {
        assert.equal(p.length, 4);
        if (i) assert.ok(p[0] > punkte[i - 1][0], `${name}.${teil}: Zeiten steigen`);
      });
      const grenze = teil === 'rumpf' ? koerper.rumpfMax_grad : 1;
      for (const p of punkte) for (const x of p.slice(1)) assert.ok(Math.abs(x) <= grenze, `${name}.${teil}: ${x}`);
    }
    const bewegt = [...g.rumpf, ...g.links, ...g.rechts].some((p) => p.slice(1).some((x) => x !== 0));
    assert.ok(bewegt, `${name} bewegt den Koerper`);
  }
  assert.deepEqual(spur(koerper.gesten.nicken.rumpf, 0), [0, 0, 0]);
  assert.deepEqual(spur(koerper.gesten.nicken.rumpf, 1), [0, 0, 0]);
  assert.deepEqual(spur(undefined, 0.5), [0, 0, 0]);
  nahe(spur(koerper.gesten.nicken.rumpf, 0.2)[0], 3);
});

test('Gesten am ganzen Koerper: Kopf und Rumpf gehen im selben Takt und kommen zur Ruhe', () => {
  const p = erzeugePose({ stimmungen, grenzen, koerper, kamera, zufall: () => 0.5 });
  // Ohne Wiegen ansehen, aber mit voller Geste: dafuer zaehlt nur die Geste selbst.
  const ruhig = { ...koerper, bewegungen: { ...koerper.bewegungen, gewicht: { ...koerper.bewegungen.gewicht, seit_grad: 0, versatz: 0, schweif: 0 } } };
  const q = erzeugePose({ stimmungen, grenzen: { ...grenzen, wiegen: { ...grenzen.wiegen, grad: 0 } }, koerper: ruhig, kamera, zufall: () => 0.5 });
  q.bild(0);
  for (const [name, erwartet] of [['nicken', 'vor'], ['kopfschuetteln', 'dreh'], ['neigen', 'seit']]) {
    const dauer = stimmungen.gesten[name].dauer_ms;
    const ab = 10000 * (1 + Object.keys(stimmungen.gesten).indexOf(name));
    for (let t = ab - 3000; t < ab; t += 16) q.bild(t);
    q.nachricht({ art: 'stimmung', name: 'neutral', geste: name }, ab);
    let rumpf = 0;
    let kopf = 0;
    let hand = 0;
    const ruhe = [...q.bild(ab).koerper.haende[0]];
    for (let t = ab; t <= ab + dauer; t += 16) {
      const b = q.bild(t);
      rumpf = Math.max(rumpf, Math.abs(b.koerper.rumpf[erwartet]));
      kopf = Math.max(kopf, Math.abs(b.kopf.nick) + Math.abs(b.kopf.dreh) + Math.abs(b.kopf.neig));
      hand = Math.max(hand, weg(b.koerper.haende[0], ruhe));
    }
    assert.ok(rumpf > 1.5, `${name}: der Rumpf geht mit (${rumpf})`);
    assert.ok(kopf > 5, `${name}: der Kopf geht mit`);
    assert.ok(hand > 0.04, `${name}: die Hand geht mit (${hand})`);
    let danach;
    for (let t = ab + dauer + 16; t <= ab + dauer + 2500; t += 16) danach = q.bild(t);
    nahe(danach.koerper.rumpf[erwartet], 0, 0.01);
    nahe(weg(danach.koerper.haende[0], ruhe), 0, 0.09);
  }
  // Eine unbekannte Geste faellt weg, auch am Koerper.
  p.bild(0);
  p.nachricht({ art: 'bewegung', verringern: true }, 0);
  p.nachricht({ art: 'stimmung', name: 'neutral', geste: 'salto' }, 16);
  assert.deepEqual(p.bild(200).koerper.rumpf, { vor: 0, seit: 0, dreh: 0 });
});

test('Bewegung verringern: von einer Geste bleibt nur ein Rest, an Kopf und Koerper', () => {
  const p = erzeugePose({ stimmungen, grenzen, koerper, kamera, zufall: () => 0.5 });
  p.nachricht({ art: 'bewegung', verringern: true }, 0);
  p.bild(0);
  p.nachricht({ art: 'stimmung', name: 'neutral', geste: 'nicken' }, 0);
  const mitten = p.bild(stimmungen.gesten.nicken.dauer_ms * 0.2);
  const rest = koerper.verringert.geste;
  assert.ok(rest > 0 && rest < 0.5);
  nahe(mitten.kopf.nick, 9 * rest, 0.01);
  nahe(mitten.koerper.rumpf.vor, 3 * rest, 0.01);
});

test('Pause: auch der Koerper steht, und danach gibt es keinen Sprung', () => {
  const p = erzeugePose({ stimmungen, grenzen, koerper, kamera, zufall: () => 0.5 });
  let b;
  for (let t = 0; t <= 3000; t += 16) b = p.bild(t);
  const vorher = JSON.stringify(b.koerper);
  p.nachricht({ art: 'pause', an: true }, 3000);
  assert.equal(JSON.stringify(p.bild(90000).koerper), vorher);
});
