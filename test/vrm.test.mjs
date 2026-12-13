// Zeichner fuer Figurdateien im Format VRM: Weg vom Pruefer zum Modell, Abbildung der 52 Gesichtswerte auf die
// Ausdruecke der Datei, Geruest und Kamera. Gezeichnet wird hier nichts (Node hat keine Grafikeinheit); das Bild
// prueft die Testseite. Jede Figurdatei entsteht im Test (zeichner/testseite/prueffigur.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pruefeVrm } from '../pruefer/vrm.mjs';
import { ladeFigurdatei } from '../zeichner/vrm/laden.mjs';
import { leseVrm } from '../zeichner/vrm/lesen.mjs';
import { erzeugeAbbildung, leereGewichte } from '../zeichner/vrm/ausdruck.mjs';
import { erzeugeGeruest, kameraFuer } from '../zeichner/vrm/geruest.mjs';
import { punkt, sicht } from '../zeichner/vrm/mathe.mjs';
import { WGSL, erzeugeVrmMaler } from '../zeichner/vrm/maler.mjs';
import { starteZeichner } from '../zeichner/zeichner.mjs';
import { farbtafel, prueffigur } from '../zeichner/testseite/prueffigur.mjs';
import { figur as kleineFigur } from './hilfe/vrm-bauen.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const figurGrenzen = lies('daten/figur-grenzen.json');
const zeichnerGrenzen = lies('daten/zeichner-grenzen.json');
const tafel = lies('daten/vrm-ausdruecke.json');
const namen52 = lies('format/gesichtswerte.json').namen;
const koerper = lies('daten/koerper.json');
const kamera = lies('daten/kamera.json');
const regeln = zeichnerGrenzen.vrm;
const lade = (bytes) => ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen, gesichtswerte: namen52 });
const werte = (eintraege) => {
  const w = new Float32Array(namen52.length);
  for (const [n, x] of Object.entries(eintraege)) w[namen52.indexOf(n)] = x;
  return w;
};
const nah = (a, b, toleranz = 1e-4) => Math.abs(a - b) <= toleranz;

test('Prueffigur: der Pruefer nimmt sie an, beide Fassungen, und nennt die Mimik grob', () => {
  for (const fassung of ['1', '0']) {
    const b = pruefeVrm(prueffigur({ fassung }), figurGrenzen, { gesichtswerte: namen52 });
    assert.deepEqual(b.befunde, [], `VRM ${fassung}`);
    assert.equal(b.mimik, 'grob');
    assert.equal(b.masse.knochen, 6);
    assert.equal(b.masse.groessteTextur, 32);
  }
  assert.equal(pruefeVrm(prueffigur({ namen: namen52 }), figurGrenzen, { gesichtswerte: namen52 }).mimik, 'voll');
});

test('Laden: erst der Pruefer, dann der Leser; Abgewiesenes wird nie gelesen', () => {
  const gut = lade(prueffigur());
  assert.equal(gut.ok, true);
  assert.equal(gut.modell.art, 'vrm1');
  assert.equal(gut.modell.netze.length, 1);
  assert.equal(gut.modell.haeute[0].gelenke.length, 6);
  assert.deepEqual(Object.keys(gut.modell.knochen).sort(), ['head', 'hips', 'leftUpperArm', 'neck', 'rightUpperArm', 'spine']);
  assert.ok(nah(gut.modell.kasten.max[1], 1.75, 1e-3) && nah(gut.modell.kasten.min[1], 0, 1e-6));
  assert.equal(gut.modell.bilder.length, 1);
  assert.equal(gut.modell.stoffe[0].bild, 0);

  // Eine Adresse in der Datei: der Pruefer weist ab, ein Modell entsteht nicht.
  const fremd = lade(prueffigur({ aendern: (g) => { g.images[0] = { uri: 'bild.png', mimeType: 'image/png' }; } }));
  assert.equal(fremd.ok, false);
  assert.equal(fremd.modell, undefined);
  assert.ok(fremd.befund.befunde.some((x) => x.code === 'adresse'));
  assert.ok(fremd.grund.length > 10);

  // Eine Erweiterung, die Abfolgen tragen kann.
  const skript = lade(prueffigur({ aendern: (g) => { g.extensionsUsed.push('KHR_interactivity'); } }));
  assert.equal(skript.ok, false);
  assert.equal(skript.modell, undefined);

  // Vom Pruefer angenommen, fuer den Zeichner aber leer: ein Satz statt eines Modells.
  const leer = lade(kleineFigur({ aendern: (g) => { g.meshes = []; g.nodes[1] = { name: 'head' }; } }));
  assert.equal(leer.ok, false);
  assert.match(leer.grund, /kein Netz/);
});

test('Leser: kaputte Verweise werden ein Satz, nie ein Wurf', () => {
  const faelle = [
    (g) => { g.accessors[0].count = 9_000_000; },
    (g) => { g.accessors[5].componentType = 5126; },
    (g) => { g.accessors[0].type = 'VEC2'; },
    (g) => { g.bufferViews[0].byteLength = 4; },
    (g) => { g.accessors[3].byteOffset = 1 << 30; },
    (g) => { g.skins[0].joints = [0, 99]; },
    (g) => { g.nodes[0].children = [0]; },
    (g) => { g.nodes[1].children = [0]; },
    (g) => { g.accessors[0].sparse = { count: 1 }; },
    (g) => { g.meshes[0].primitives[0].targets[0].POSITION = 2; },
    (g) => { delete g.extensions.VRMC_vrm; },
  ];
  for (const [i, aendern] of faelle.entries()) {
    const r = leseVrm(prueffigur({ aendern }), regeln);
    assert.equal(r.modell, undefined, `Fall ${i}`);
    assert.ok(typeof r.fehler === 'string' && r.fehler.length > 10, `Fall ${i}`);
  }
  // Zufaellig beschaedigte Dateien: gleich welches Byte kippt, der Leser antwortet.
  const gut = prueffigur();
  let saat = 7;
  const zufall = () => (saat = (saat * 1103515245 + 12345) >>> 0) / 2 ** 32;
  for (let lauf = 0; lauf < 200; lauf++) {
    const b = gut.slice();
    for (let k = 0; k < 6; k++) b[20 + Math.floor(zufall() * (b.length - 20))] = Math.floor(zufall() * 256);
    const r = leseVrm(b, regeln);
    assert.ok(r.modell || typeof r.fehler === 'string');
    assert.doesNotThrow(() => lade(b));
  }
  for (const b of [new Uint8Array(0), new Uint8Array(64), 'text', null]) assert.ok(leseVrm(b, regeln).fehler);
});

test('Leser: die Summe der Formpunkte ueber alle Netzteile ist begrenzt, die Grenze steht in den Daten', () => {
  const bytes = prueffigur();
  const gut = leseVrm(bytes, regeln);
  const summe = gut.modell.netze.flatMap((n) => n.teile).flatMap((t) => t.formen).reduce((s, f) => s + f.stellen.length, 0);
  assert.ok(summe > 0, 'die Prueffigur hat Formen, die Punkte bewegen');
  assert.ok(Number.isSafeInteger(regeln.formpunkteMax) && regeln.formpunkteMax >= summe);
  // Genau an der Grenze geht es, einen Punkt darunter nicht.
  assert.ok(leseVrm(bytes, { ...regeln, formpunkteMax: summe }).modell);
  const zuViel = leseVrm(bytes, { ...regeln, formpunkteMax: summe - 1 });
  assert.equal(zuViel.modell, undefined);
  assert.match(zuViel.fehler, /Formen der Figur bewegen zusammen zu viele Punkte/);
  // Die Summe zaehlt ueber Netzteile hinweg: dasselbe Netzteil zweimal ueberschreitet eine Grenze, die eines haelt.
  const doppelt = prueffigur({ aendern: (g) => { g.meshes[0].primitives.push(structuredClone(g.meshes[0].primitives[0])); } });
  const einzeln = leseVrm(prueffigur(), regeln).modell.netze[0].teile[0].formen.reduce((s, f) => s + f.stellen.length, 0);
  assert.ok(leseVrm(doppelt, { ...regeln, formpunkteMax: einzeln * 2 }).modell);
  assert.match(leseVrm(doppelt, { ...regeln, formpunkteMax: einzeln * 2 - 1 }).fehler, /zu viele Punkte/);
  // Der Weg ueber den Pruefer meldet denselben Satz als Grund.
  const eng = structuredClone(zeichnerGrenzen);
  eng.vrm.formpunkteMax = summe - 1;
  const r = ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen: eng, gesichtswerte: namen52 });
  assert.equal(r.ok, false);
  assert.match(r.grund, /zu viele Punkte/);
  // Ohne die Grenze in den Daten liest der Leser keine Form: eine fehlende Zahl ist kein Freibrief.
  const ohne = { ...regeln };
  delete ohne.formpunkteMax;
  assert.equal(leseVrm(bytes, ohne).modell, undefined);
});

test('Tafel der Ausdruecke: jeder der 52 Gesichtswerte hat einen Ersatz oder steht ausdruecklich ohne', () => {
  const imErsatz = new Set(tafel.ersatz.flatMap((e) => Object.keys(e.aus)));
  for (const n of namen52) assert.ok(imErsatz.has(n) !== tafel.ohneErsatz.includes(n), `${n}: genau einmal`);
  for (const n of [...imErsatz, ...tafel.ohneErsatz]) assert.ok(namen52.includes(n), `${n} ist kein Gesichtswert`);
  const bekannt = new Set(Object.values(tafel.vrm0));
  for (const e of tafel.ersatz) {
    assert.ok(bekannt.has(e.ausdruck) || ['surprised'].includes(e.ausdruck), `${e.ausdruck}: Name nach VRM 1.0`);
    for (const x of Object.values(e.aus)) assert.ok(Math.abs(x) <= 1);
    for (const n of e.nurOhne ?? []) assert.ok(tafel.ersatz.some((y) => y.ausdruck === n));
  }
  // Die fuenf Mundformen, die der Pruefer fuer die grobe Mimik verlangt, haben alle einen Ersatz.
  for (const n of figurGrenzen.vrm.mundformen.vrm1) assert.ok(tafel.ersatz.some((e) => e.ausdruck === n), n);
  for (const n of figurGrenzen.vrm.mundformen.vrm0) assert.ok(figurGrenzen.vrm.mundformen.vrm1.includes(tafel.vrm0[n]), n);
});

test('Abbildung grob: die Gesichtswerte bewegen die Mundformen und Lider der Datei, in beiden Fassungen', () => {
  for (const fassung of ['1', '0']) {
    const { modell } = lade(prueffigur({ fassung }));
    const a = erzeugeAbbildung(modell, namen52, tafel);
    assert.equal(a.mimik, 'grob');
    assert.deepEqual(a.direkt, []);
    // blink entfaellt, weil die Datei beide Lider einzeln hat.
    assert.deepEqual(a.ersatz, ['aa', 'oh', 'ou', 'ih', 'ee', 'blinkLeft', 'blinkRight'], `VRM ${fassung}`);
    const g = leereGewichte(modell);
    const form = (eintraege) => Array.from(a.gewichte(werte(eintraege), g)[0].slice(0, 7), (x) => Math.round(x * 100) / 100);
    assert.deepEqual(form({}), [0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(form({ jawOpen: 1 }), [1, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(form({ jawOpen: 0.5, mouthFunnel: 0.5 }), [0.2, 0, 0, 0, 0.5, 0, 0]);
    assert.deepEqual(form({ mouthPucker: 1, jawOpen: 0.3 }), [0, 0, 1, 0, 0, 0, 0]);
    assert.deepEqual(form({ eyeBlinkLeft: 1 }), [0, 0, 0, 0, 0, 1, 0]);
    assert.deepEqual(form({ eyeBlinkRight: 0.25 }), [0, 0, 0, 0, 0, 0, 0.25]);
    // Ein Wert ohne Ersatz und ohne Form aendert nichts.
    assert.deepEqual(form({ tongueOut: 1, cheekPuff: 1 }), [0, 0, 0, 0, 0, 0, 0]);
  }
});

test('Abbildung voll: traegt die Datei die 52 Formen, geht jeder Wert eins zu eins und kein Ersatz dazu', () => {
  const { modell } = lade(prueffigur({ namen: namen52 }));
  const a = erzeugeAbbildung(modell, namen52, tafel);
  assert.equal(a.mimik, 'voll');
  assert.equal(a.direkt.length, 52);
  assert.deepEqual(a.ersatz, []);
  const g = leereGewichte(modell);
  namen52.forEach((n, i) => {
    const feld = a.gewichte(werte({ [n]: 0.75 }), g)[0];
    feld.forEach((x, j) => assert.ok(nah(x, j === 7 + i ? 0.75 : 0), `${n}: Form ${j}`));
  });
  // Gross- und Kleinschreibung der Formnamen zaehlt nicht; ein eigener Ausdruck mit dem Namen geht vor.
  const gross = lade(prueffigur({ namen: ['JawOpen'], aendern: (gl) => { gl.extensions.VRMC_vrm.expressions.custom = { eyeBlinkLeft: { morphTargetBinds: [{ node: 6, index: 5, weight: 0.5 }] } }; } })).modell;
  const b = erzeugeAbbildung(gross, namen52, tafel);
  assert.deepEqual(b.direkt, ['eyeBlinkLeft', 'jawOpen']);
  assert.ok(!b.ersatz.includes('aa') && !b.ersatz.includes('blinkLeft') && b.ersatz.includes('blinkRight'));
  const feld = b.gewichte(werte({ jawOpen: 1, eyeBlinkLeft: 1 }), leereGewichte(gross))[0];
  assert.deepEqual(Array.from(feld), [0, 0, 0, 0, 0, 0.5, 0, 1]);
});

test('Geruest: Arme haengen, der Kopf nickt zum Betrachter, VRM 0.x steht gleich da wie 1.0', () => {
  for (const fassung of ['1', '0']) {
    const { modell } = lade(prueffigur({ fassung }));
    const geruest = erzeugeGeruest(modell, regeln);
    assert.ok(nah(geruest.kasten.max[1], 1.75, 1e-3));
    assert.ok(nah(geruest.kopfOrt[1], 1.52, 1e-4));
    const ruhe = geruest.rechne(null).map((m) => Float32Array.from(m));
    const richtung = (m, v) => { const a = punkt(m, [0, 0, 0]); const b = punkt(m, v); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; };
    // Der linke Arm der Figur haengt im Bild rechts (+x) und zeigt nach unten. In der Datei zeigt er zur Seite:
    // +x bei VRM 1.0, −x bei der umgedrehten Fassung 0.x.
    const seite = fassung === '0' ? -1 : 1;
    const links = richtung(ruhe[modell.knochen.leftUpperArm], [seite, 0, 0]);
    const rechts = richtung(ruhe[modell.knochen.rightUpperArm], [-seite, 0, 0]);
    assert.ok(ruhe[modell.knochen.leftUpperArm][12] > 0.1 && ruhe[modell.knochen.rightUpperArm][12] < -0.1, `VRM ${fassung}: Seiten`);
    assert.ok(links[1] < -0.8 && links[0] > 0.2, `VRM ${fassung}: linker Arm ${links}`);
    assert.ok(rechts[1] < -0.8 && rechts[0] < -0.2, `VRM ${fassung}: rechter Arm ${rechts}`);
    // Nicken: der Scheitel wandert zum Betrachter (+z); Drehen: die Nase wandert nach +x.
    const nick = geruest.rechne({ kopf: { nick: 20, dreh: 0, neig: 0 }, blick: { x: 0, y: 0 } });
    const hoch = richtung(nick[modell.knochen.head], [0, 1, 0]);
    assert.ok(hoch[2] > 0.25 && hoch[1] > 0.8, `VRM ${fassung}: nicken ${hoch}`);
    const dreh = geruest.rechne({ kopf: { nick: 0, dreh: 20, neig: 0 }, blick: { x: 0, y: 0 } });
    const nase = richtung(dreh[modell.knochen.head], [0, 0, seite]);
    assert.ok(nase[0] > 0.2 && nase[2] > 0.8, `VRM ${fassung}: drehen ${nase}`);
    // Die Hautmatrix der Hueften ist in Ruhe die Lage der ganzen Figur (Einheit oder die halbe Drehung).
    const ziel = new Float32Array(6 * 16);
    geruest.haut(modell.haeute[0], geruest.rechne(null), ziel, 0);
    assert.ok(nah(ziel[5], 1) && nah(ziel[0], seite) && nah(ziel[13], 0, 1e-5));
  }
});

test('Kamera: die ganze Figurdatei steht im Bild, nah sitzt auf dem Kopf', () => {
  const { modell } = lade(prueffigur());
  const geruest = erzeugeGeruest(modell, regeln);
  const abstand = (e) => ({ mitteY: e.mitte_y, halb: e.halb, abstand: e.halb * kamera.abstand });
  const ganz = kameraFuer(abstand(kamera.einstellungen.ganz), geruest, koerper.masse.boden_y, regeln);
  assert.ok(ganz.mitteY - ganz.halb <= 0.001, 'Boden im Bild');
  assert.ok(ganz.mitteY + ganz.halb >= 1.75, 'Scheitel im Bild');
  assert.ok(ganz.halb < 1.5, 'nicht verloren klein');
  const nahe = kameraFuer(abstand(kamera.einstellungen.nah), geruest, koerper.masse.boden_y, regeln);
  assert.ok(nahe.mitteY > 1.52 && nahe.mitteY < 1.75);
  assert.ok(nahe.halb < 0.3);
  assert.ok(nah(nahe.abstand / nahe.halb, kamera.abstand, 1e-6), 'gleicher Bildwinkel');
  // Ein Punkt in der Bildmitte landet in der Mitte, einer am oberen Rand bei +1.
  const m = sicht(nahe.mitteY, nahe.halb, nahe.abstand, 1, 0.1, 10);
  const bild = (p) => { const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; const q = punkt(m, p); return [q[0] / w, q[1] / w, q[2] / w]; };
  assert.ok(nah(bild([0, nahe.mitteY, 0])[1], 0, 1e-5));
  assert.ok(nah(bild([0, nahe.mitteY + nahe.halb, 0])[1], 1, 1e-5));
  const tiefe = bild([0, nahe.mitteY, 0])[2];
  assert.ok(tiefe > 0 && tiefe < 1);
});

test('Zeichner: ohne WebGPU zeigt eine Figurdatei das Ersatzbild der mitgelieferten Figur und sagt warum', async () => {
  const { modell } = lade(prueffigur());
  const stand = [];
  const flaeche = () => ({ width: 300, height: 400, getContext: () => null });
  const z = await starteZeichner({
    neueFlaeche: flaeche, figur: lies('figuren/funke/figur.json'), stimmungen: lies('daten/stimmungen.json'), grenzen: zeichnerGrenzen, koerper, kamera,
    detailstufen: lies('daten/detailstufen.json'), mundVorsilben: ['jaw', 'mouth', 'tongue'], datei: { modell, tafel, maler: erzeugeVrmMaler },
    melde: (m) => { if (m.art === 'stand') stand.push(`${m.zustand}:${m.grund ?? ''}`); }, gpu: undefined, uhr: () => 0, naechstesBild: () => {},
  });
  assert.deepEqual(stand, ['laedt:', 'fehler:keine Zeichenflaeche']);
  z.ende();
  // Der Einstieg des Zeichners bettet den Code fuer Figurdateien nicht selbst ein.
  assert.ok(!readFileSync(new URL('../zeichner/zeichner.mjs', import.meta.url), 'utf8').includes("from './vrm/"));
});

test('Zeichenprogramm und Farbtafel: Form steht', () => {
  for (const teil of ['@vertex fn vs', '@fragment fn fs', 'array<mat4x4f>', 'discard']) assert.ok(WGSL.includes(teil), teil);
  const bild = farbtafel([[1, 2, 3], [4, 5, 6]], 4);
  assert.deepEqual([...bild.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(new DataView(bild.buffer).getUint32(16), 8);
  assert.equal(new DataView(bild.buffer).getUint32(20), 4);
});
