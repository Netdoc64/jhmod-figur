// Zeichner fuer Figurdateien im Format VRM: Weg vom Pruefer zum Modell, Abbildung der 52 Gesichtswerte auf die
// Ausdruecke der Datei, Geruest und Kamera. Gezeichnet wird hier nichts (Node hat keine Grafikeinheit); das Bild
// prueft die Testseite. Jede Figurdatei entsteht im Test (zeichner/testseite/prueffigur.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pruefeVrm } from '../pruefer/vrm.mjs';
import { grenzenFuerRechner, ladeFigurdatei } from '../zeichner/vrm/laden.mjs';
import { knochenName, leseVrm } from '../zeichner/vrm/lesen.mjs';
import { erzeugeAbbildung, formName, leereGewichte } from '../zeichner/vrm/ausdruck.mjs';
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
const knochenNamen = lies('daten/knochen-namen.json');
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
    // Zahlen, die nicht in der Datei liegen: kein Speicher dafuer.
    (g) => { delete g.accessors[0].bufferView; },
    (g) => { delete g.accessors[0].bufferView; g.accessors[0].count = 40000000; },
    (g) => { g.bufferViews[g.accessors[0].bufferView].byteStride = 1; },
    (g) => { g.meshes[0].primitives[0].targets[0].POSITION = 2; },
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

test('Leser: ueber dem Budget der Formpunkte bleibt eine Form ohne Wirkung; die Figur wird trotzdem gelesen', () => {
  const bytes = prueffigur();
  const gut = leseVrm(bytes, regeln);
  const summe = gut.modell.netze.flatMap((n) => n.teile).flatMap((t) => t.formen).reduce((s, f) => s + f.stellen.length, 0);
  assert.ok(summe > 0, 'die Prueffigur hat Formen, die Punkte bewegen');
  assert.ok(Number.isSafeInteger(regeln.formpunkteMax) && regeln.formpunkteMax >= summe);
  // Genau im Budget fehlt nichts; einen Punkt darunter bleibt die letzte Form leer, und das Modell sagt es.
  const genau = leseVrm(bytes, { ...regeln, formpunkteMax: summe }).modell;
  assert.deepEqual([genau.ausgelassen.formen, genau.hinweise], [0, []]);
  const knapp = leseVrm(bytes, { ...regeln, formpunkteMax: summe - 1 }).modell;
  assert.equal(knapp.ausgelassen.formen, 1);
  assert.match(knapp.hinweise[0], /1 Formen der Figur weggelassen/);
  assert.equal(knapp.netze[0].formen, genau.netze[0].formen, 'die Zaehlung der Formen bleibt, damit Ausdruecke weiter passen');
  assert.equal(knapp.netze[0].teile[0].formen.at(-1).stellen.length, 0);
  // Die Summe zaehlt ueber Netzteile hinweg: dasselbe Netzteil zweimal ueberschreitet eine Grenze, die eines haelt.
  const doppelt = prueffigur({ aendern: (g) => { g.meshes[0].primitives.push(structuredClone(g.meshes[0].primitives[0])); } });
  const einzeln = leseVrm(prueffigur(), regeln).modell.netze[0].teile[0].formen.reduce((s, f) => s + f.stellen.length, 0);
  assert.equal(leseVrm(doppelt, { ...regeln, formpunkteMax: einzeln * 2 }).modell.ausgelassen.formen, 0);
  assert.equal(leseVrm(doppelt, { ...regeln, formpunkteMax: einzeln * 2 - 1 }).modell.ausgelassen.formen, 1);
  // Der Weg ueber den Pruefer liefert das Modell mit dem Hinweis.
  const eng = structuredClone(zeichnerGrenzen);
  eng.vrm.formpunkteMax = summe - 1;
  delete eng.vrm.rechner;
  const r = ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen: eng, gesichtswerte: namen52 });
  assert.equal(r.ok, true);
  assert.equal(r.modell.hinweise.length, 1);
  // Ohne die Zahl in den Daten liest der Leser keine Form: eine fehlende Zahl ist kein Freibrief.
  const ohne = { ...regeln };
  delete ohne.formpunkteMax;
  const leer = leseVrm(bytes, ohne).modell;
  assert.equal(leer.netze.flatMap((n) => n.teile).flatMap((t) => t.formen).reduce((s, f) => s + f.stellen.length, 0), 0);
});

test('Leser: eine Figur ueber dem Budget der Punkte wird ausgeduennt und bleibt ganz', () => {
  const voll = leseVrm(prueffigur(), regeln).modell;
  const punkte = voll.netze[0].teile[0].punkte.length / 3;
  assert.deepEqual([voll.ausgeduennt.teile, voll.hinweise], [0, []]);
  const doppelt = prueffigur({ aendern: (g) => { g.meshes[0].primitives.push(structuredClone(g.meshes[0].primitives[0])); } });
  for (const max of [punkte * 2 - 1, punkte, Math.floor(punkte * 0.6)]) {
    const m = leseVrm(doppelt, { ...regeln, punkteMax: max }).modell;
    const teile = m.netze[0].teile;
    assert.equal(teile.length, 2, 'kein Teil faellt weg');
    const zahl = teile.reduce((s, t) => s + t.punkte.length / 3, 0);
    assert.ok(zahl <= max && zahl > 0, `${zahl} <= ${max}`);
    assert.deepEqual([m.ausgeduennt.teile, m.ausgeduennt.von, m.ausgeduennt.auf, m.ausgelassen.teile], [2, punkte * 2, zahl, 0]);
    assert.match(m.hinweise[0], /ausgedünnt/);
    for (const t of teile) {
      const n = t.punkte.length / 3;
      assert.ok(t.verweise.length >= 3 && t.verweise.length % 3 === 0);
      assert.ok(t.verweise.every((v) => v < n));
      // Jedes Feld folgt denselben Punkten, auch Knochen und Formen.
      assert.deepEqual([t.normalen?.length ?? n * 3, t.uv?.length ?? n * 2, t.gelenke?.length ?? n * 4, t.gewichte?.length ?? n * 4], [n * 3, n * 2, n * 4, n * 4]);
      for (const f of t.formen) assert.ok(f.stellen.every((s) => s < n) && f.delta.length === f.stellen.length * 3);
    }
    // Die Figur bleibt so gross, wie sie war (auf eine Gitterzelle genau).
    const hoch = (k) => k.max[1] - k.min[1];
    assert.ok(Math.abs(hoch(m.kasten) - hoch(voll.kasten)) < hoch(voll.kasten) * 0.25);
  }
  // Bliebe einem Teil weniger als mindestPunkte, faellt es weg; bleibt keines, sagt der Leser, woran es liegt.
  assert.match(leseVrm(prueffigur(), { ...regeln, punkteMax: regeln.ausduennen.mindestPunkte - 1 }).fehler, /für diesen Rechner zu groß/);
});

test('Leser: ohne Ausduennen wird ein Netzteil ueber dem Budget weggelassen, nicht die Figur abgewiesen', () => {
  const fest = { ...regeln, ausduennen: { an: false } };
  const punkte = leseVrm(prueffigur(), regeln).modell.netze[0].teile[0].punkte.length / 3;
  const doppelt = prueffigur({ aendern: (g) => { g.meshes[0].primitives.push(structuredClone(g.meshes[0].primitives[0])); } });
  assert.equal(leseVrm(doppelt, { ...fest, punkteMax: punkte * 2 }).modell.ausgelassen.teile, 0);
  const m = leseVrm(doppelt, { ...fest, punkteMax: punkte * 2 - 1 }).modell;
  assert.equal(m.netze[0].teile.length, 1);
  assert.deepEqual([m.ausgelassen.teile, m.ausgelassen.punkte], [1, punkte]);
  assert.match(m.hinweise[0], /1 Teile der Figur weggelassen/);
  // Passt gar nichts, sagt der Leser, woran es liegt.
  assert.match(leseVrm(prueffigur(), { ...fest, punkteMax: punkte - 1 }).fehler, /für diesen Rechner zu groß/);
});

test('Grenzen je Rechner: die hoechste erreichte Stufe ersetzt die Grundwerte, ohne Angabe gelten die Grundwerte', () => {
  const stufen = regeln.rechner.stufen;
  assert.ok(stufen.length >= 1);
  assert.equal(grenzenFuerRechner(regeln, null), regeln);
  assert.equal(grenzenFuerRechner(regeln, { speicher_gb: undefined }), regeln);
  assert.equal(grenzenFuerRechner(regeln, { speicher_gb: 0.5 }).punkteMax, regeln.punkteMax);
  const hoch = [...stufen].sort((a, b) => a.ab_gb - b.ab_gb).at(-1);
  const g = grenzenFuerRechner(regeln, { speicher_gb: hoch.ab_gb });
  for (const [feld, wert] of Object.entries(hoch)) if (feld !== 'ab_gb') assert.equal(g[feld], wert, feld);
  assert.equal(g.armeSenken_grad, regeln.armeSenken_grad, 'was die Stufe nicht nennt, bleibt');
  assert.equal(g.ab_gb, undefined);
  // Jede Stufe nennt nur Felder, die es als Grundwert gibt, und keine senkt einen.
  for (const s of stufen) for (const [feld, wert] of Object.entries(s)) if (feld !== 'ab_gb') assert.ok(Number.isFinite(regeln[feld]) && wert >= regeln[feld], `${s.ab_gb} GB: ${feld}`);
  // Ein Browser nennt hoechstens 8 GB: eine Stufe darueber wuerde dort nie gelten.
  const eng = ladeFigurdatei(prueffigur(), { figurGrenzen, zeichnerGrenzen: { ...zeichnerGrenzen, vrm: { ...regeln, punkteMax: 1, rechner: { stufen: [{ ab_gb: 4, punkteMax: regeln.punkteMax }] } } }, gesichtswerte: namen52, rechner: { speicher_gb: 8 } });
  assert.equal(eng.ok, true, 'der Weg ueber laden.mjs rechnet mit den Werten des Rechners');
});

// ── GLB ohne VRM-Angaben ─────────────────────────────────────────────────────────────────────────────────────

const MIXAMO = ['mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Neck', 'mixamorig:Head', 'mixamorig:LeftArm', 'mixamorig:RightArm'];
/** Die Prueffigur ohne VRM-Angaben, mit den Knochennamen eines verbreiteten Skeletts. */
const glbFigur = ({ namen = [], knochen = MIXAMO, aendern = () => {} } = {}) => prueffigur({ namen, aendern: (g) => {
  delete g.extensions;
  delete g.extensionsUsed;
  knochen.forEach((name, i) => { g.nodes[i].name = name; });
  aendern(g);
} });
const ladeGlb = (bytes, mehr = {}) => ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen, gesichtswerte: namen52, knochenNamen, ...mehr });

test('GLB: ohne VRM-Angaben wird die Figur gelesen; Knochen findet der Leser am Namen', () => {
  const r = ladeGlb(glbFigur());
  assert.equal(r.ok, true, r.grund);
  assert.equal(r.befund.art, 'glb');
  assert.equal(r.modell.art, 'glb');
  assert.deepEqual(r.modell.knochen, { head: 3, neck: 2, leftUpperArm: 4, rightUpperArm: 5 });
  // Andere Schreibweisen desselben Skeletts und andere Werkzeuge.
  for (const [name, soll] of [['Head', 'head'], ['Bip001 Head', 'head'], ['CC_Base_Head', 'head'], ['J_Bip_C_Neck', 'neck'], ['upperarm_l', 'leftUpperArm'], ['upper_arm.R', 'rightUpperArm'], ['mixamorig1:LeftEye', null]]) {
    const n = knochenName(name, knochenNamen);
    const treffer = Object.entries(knochenNamen.knochen).find(([, liste]) => liste.includes(n))?.[0] ?? null;
    if (soll) assert.equal(treffer, soll, name);
  }
  assert.equal(knochenName('mixamorig:Head', knochenNamen), 'head');
  assert.equal(knochenName('Armature|DEF-head', knochenNamen), 'head');
  assert.equal(knochenName('def', knochenNamen), 'def', 'eine Vorsilbe allein bleibt ein Name');
  // Keine Vorsilbe ist der Anfang eines Namens der Tafel: sonst fiele er beim Vereinfachen weg.
  for (const v of knochenNamen.vorsilben) for (const n of Object.values(knochenNamen.knochen).flat()) assert.ok(!n.startsWith(v), `${v} / ${n}`);
  // Die Tafel nennt ihre Namen schon vereinfacht, und kein Name steht bei zwei Knochen.
  const alle = Object.values(knochenNamen.knochen).flat();
  for (const n of alle) assert.equal(n, n.toLowerCase().replace(/[^a-z0-9]/g, ''), n);
  assert.equal(new Set(alle).size, alle.length);
  // Ohne Tafel oder mit unbekannten Namen: keine Knochen, aber ein Modell.
  assert.deepEqual(ladeGlb(glbFigur(), { knochenNamen: null }).modell.knochen, {});
  const fremd = ladeGlb(glbFigur({ knochen: ['a', 'b', 'c', 'd', 'e', 'f'] }));
  assert.equal(fremd.ok, true);
  assert.deepEqual(fremd.modell.knochen, {});
  // Ein Knoten gleichen Namens, der zu keiner Haut gehoert, geht nicht vor.
  const doppelt = ladeGlb(glbFigur({ aendern: (g) => { g.nodes.push({ name: 'Head' }); g.scenes[0].nodes.unshift(g.nodes.length - 1); } }));
  assert.equal(doppelt.modell.knochen.head, 3);
});

test('GLB: der Kopf dreht sich, die Arme senken sich nur um den Rest, ohne Skelett steht die Figur', () => {
  const m = ladeGlb(glbFigur()).modell;
  const geruest = erzeugeGeruest(m, regeln);
  const ruhe = geruest.rechne(null)[m.knochen.head].slice();
  const gedreht = geruest.rechne({ kopf: { nick: 0, dreh: 20, neig: 0 }, blick: { x: 0, y: 0 } })[m.knochen.head];
  assert.ok(Math.abs(gedreht[0] - ruhe[0]) > 0.01, 'der Kopfknochen dreht sich mit der Pose');
  assert.ok(geruest.kopfOrt, 'die Kamera findet den Kopf');
  // Arme ohne Unterarm: der Leser weiss nicht, wie sie haengen, und laesst sie stehen.
  const arm = m.knochen.leftUpperArm;
  assert.deepEqual(Array.from(geruest.rechne(null)[arm]), Array.from(erzeugeGeruest({ ...m, knochen: {} }, regeln).rechne(null)[arm]));
  // Mit Unterarm: haengt der Arm schon 45 Grad, wird nur der Rest gesenkt; haengt er tiefer als das Ziel, nichts.
  const mitUnterarm = (dx, dy) => ladeGlb(glbFigur({ aendern: (g) => {
    g.nodes.push({ name: 'mixamorig:LeftForeArm', translation: [dx, dy, 0] }, { name: 'mixamorig:RightForeArm', translation: [-dx, dy, 0] });
    g.nodes[4].children = [g.nodes.length - 2];
    g.nodes[5].children = [g.nodes.length - 1];
  } })).modell;
  const winkel = (modell) => {
    const welt = erzeugeGeruest(modell, regeln).rechne(null);
    const a = welt[modell.knochen.leftUpperArm];
    const b = welt[modell.knoten[modell.knochen.leftUpperArm].kinder[0]];
    return Math.atan2(-(b[13] - a[13]), Math.abs(b[12] - a[12])) * 180 / Math.PI;
  };
  assert.ok(nah(winkel(mitUnterarm(0.2, 0)), regeln.armeSenken_grad, 0.01), 'aus der T-Haltung: ganz');
  assert.ok(nah(winkel(mitUnterarm(0.2, -0.2)), regeln.armeSenken_grad, 0.01), 'aus 45 Grad: bis zum selben Ziel');
  assert.ok(nah(winkel(mitUnterarm(0.02, -0.2)), Math.atan2(0.2, 0.02) * 180 / Math.PI, 0.01), 'haengt schon tiefer: bleibt');

  const starr = ladeGlb(glbFigur({ aendern: (g) => {
    delete g.skins;
    delete g.nodes[6].skin;
    delete g.meshes[0].primitives[0].attributes.JOINTS_0;
    delete g.meshes[0].primitives[0].attributes.WEIGHTS_0;
  } }));
  assert.equal(starr.ok, true, starr.grund);
  assert.equal(starr.modell.haeute.length, 0);
  assert.ok(starr.befund.hinweise.some((h) => /kein Skelett/.test(h)));
  assert.ok(erzeugeGeruest(starr.modell, regeln).rechne({ kopf: { nick: 5, dreh: 5, neig: 0 }, blick: { x: 0, y: 0 } }));
});

test('GLB: Formen gehen ueber ihre Namen: die 52 Gesichtswerte direkt, bekannte Mundformen ueber den Ersatz', () => {
  // Die Prueffigur traegt aa, ih, ou, ee, oh und zweimal Blinzeln als Formen, aber keinen Ausdruck.
  const grob = ladeGlb(glbFigur()).modell;
  assert.deepEqual(grob.ausdruecke, []);
  const a = erzeugeAbbildung(grob, namen52, tafel);
  assert.equal(a.mimik, 'grob');
  const g = a.gewichte(werte({ jawOpen: 1, eyeBlinkLeft: 1 }), leereGewichte(grob));
  const stelle = (name) => grob.netze[0].formNamen.indexOf(name);
  assert.equal(g[0][stelle('aa')], 1, 'der offene Kiefer treibt die Form aa');
  assert.equal(g[0][stelle('blinkLeft')], 1);
  assert.equal(g[0][stelle('oh')], 0);
  // Dieselbe Datei als VRM gelesen haette Ausdruecke; ohne sie zaehlt die Tafel nur bei GLB.
  assert.equal(erzeugeAbbildung({ ...grob, art: 'vrm1' }, namen52, tafel).mimik, 'keine');

  // Feine Formen, wie Werkzeuge sie schreiben: mit Netzname davor, mit Kurzform fuer die Seite, gross geschrieben.
  const schreibweise = (n) => (n.endsWith('Left') ? `Face.${n.slice(0, -4)}_L` : n.endsWith('Right') ? `Face.${n.slice(0, -5)}_R` : n.toUpperCase());
  const voll = ladeGlb(glbFigur({ namen: namen52.map(schreibweise) })).modell;
  const b = erzeugeAbbildung(voll, namen52, tafel);
  assert.equal(b.mimik, 'voll');
  assert.equal(b.direkt.length, namen52.length);
  assert.equal(formName('Face.eyeBlink_L', tafel.formnamen), 'eyeblinkleft');
  assert.equal(formName('JAWOPEN', tafel.formnamen), 'jawopen');
  // Jeder Formname der Tafel ist schon vereinfacht und zeigt auf einen Ausdruck, den der Ersatz kennt.
  const bekannt = new Set(tafel.ersatz.map((e) => e.ausdruck));
  for (const [roh, name] of Object.entries(tafel.formAlsAusdruck.namen)) {
    assert.equal(formName(roh, tafel.formnamen), roh, roh);
    assert.ok(bekannt.has(name), `${roh} -> ${name}`);
  }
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
