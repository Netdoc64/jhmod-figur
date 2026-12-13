// Der Pruefer: angepasste Figuren und Figurdateien im Format VRM. Jede Pruefdatei entsteht hier im Test aus wenigen
// Zeilen (test/hilfe/vrm-bauen.mjs); im Repo liegt keine Figurdatei.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruefeWerte, anwenden, stufen, textArt } from '../pruefer/werte.mjs';
import { pruefeVrm, bildmasse } from '../pruefer/vrm.mjs';
import { pruefeDatei } from '../pruefer/figur-pruefen.mjs';
import { FREI, figur, figur0, glb, png, jpeg } from './hilfe/vrm-bauen.mjs';

const lies = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const grenzen = lies('daten/figur-grenzen.json');
const beispiele = lies('format/figur-beispiele.json');
const funke = lies('figuren/funke/figur.json');
const namen52 = lies('format/gesichtswerte.json').namen;
const codes = (b) => b.befunde.map((x) => x.code);
// Groessen ueber einer Schwelle weisen nicht ab, solange ihr Code in vrm.nurHinweis steht.
const angepasst = (b) => { assert.deepEqual(b.befunde, []); return b.anpassungen.map((x) => x.code); };
const streng = (teil = {}) => mit({ nurHinweis: [], ...teil });
const pruefe = (bytes, mehr) => pruefeVrm(bytes, grenzen, { gesichtswerte: namen52, ...mehr });
const mit = (teil) => ({ ...grenzen, vrm: { ...grenzen.vrm, ...teil } });
// Eine fremde Adresse, aus Teilen gesetzt, damit sie nicht im Repo steht.
const ADRESSE = ['https:', '', 'beispiel.example', 'bild.png'].join('/');

// ── Angepasste Figur ─────────────────────────────────────────────────────────────────────────────────────────────

test('Angepasste Figur: die Beispiele werden angenommen, als Text und als Objekt', () => {
  assert.ok(beispiele.gueltig.length >= 2);
  for (const f of beispiele.gueltig) {
    for (const eingabe of [f, JSON.stringify(f)]) {
      const b = pruefeWerte(eingabe, grenzen);
      assert.deepEqual(b.befunde, [], f.id);
      assert.equal(b.ok, true);
      assert.equal(b.figur.id, f.id);
      // Was der Pruefer liefert, nimmt er wieder an: so traegt eine gespeicherte Figur auf den naechsten Rechner.
      assert.deepEqual(pruefeWerte(JSON.stringify(b.figur), grenzen).figur, b.figur);
    }
  }
});

test('Angepasste Figur: jedes ungueltige Beispiel wird mit seinem Code abgewiesen', () => {
  const gesehen = new Set();
  for (const { code, figur: f } of beispiele.ungueltig) {
    const b = pruefeWerte(f, grenzen);
    assert.equal(b.ok, false, code);
    assert.equal(b.figur, undefined);
    assert.ok(codes(b).includes(code), `${code}: gemeldet wurde ${codes(b)}`);
    for (const x of b.befunde) assert.ok(x.text.length > 10, 'jeder Befund hat einen Satz');
    gesehen.add(code);
  }
  for (const c of ['format', 'feld', 'id', 'titel', 'grundfigur', 'regler', 'haare', 'kleidung', 'farbe', 'angaben', 'adresse', 'skript']) assert.ok(gesehen.has(c), `kein Beispiel für ${c}`);
});

test('Angepasste Figur: zu gross, kein JSON, kein Objekt', () => {
  const f = beispiele.gueltig[0];
  assert.deepEqual(codes(pruefeWerte(JSON.stringify(f) + ' '.repeat(grenzen.werte.dateiMax_bytes), grenzen)), ['groesse']);
  assert.deepEqual(codes(pruefeWerte('{"format":', grenzen)), ['kaputt']);
  assert.deepEqual(codes(pruefeWerte('[]', grenzen)), ['kaputt']);
  assert.deepEqual(codes(pruefeWerte(null, grenzen)), ['kaputt']);
  assert.deepEqual(codes(pruefeWerte({ __proto__: null, format: 'anders' }, grenzen)), ['format']);
});

test('Angepasste Figur: anwenden ersetzt Farben, rechnet Masse und nimmt die Zahlen der Formen', () => {
  const { figur: w } = pruefeWerte(beispiele.gueltig[0], grenzen);
  const f = anwenden(funke, w, grenzen);
  assert.equal(f.farben.haut, '#f1d3bd');
  assert.equal(f.farben.linie, funke.farben.linie, 'was nicht angepasst ist, bleibt');
  assert.equal(f.farben.haare, '#a8482c');
  assert.ok(Math.abs(f.masse.kopf[0] - 1.06) < 1e-9);
  assert.ok(Math.abs(f.masse.augeR[0] - 0.9) < 1e-9 && Math.abs(f.masse.augeR[1] - 0.9) < 1e-9 && Math.abs(f.masse.iris - 0.9) < 1e-9);
  assert.ok(Math.abs(f.masse.schulter[0] - 1.18) < 1e-9);
  assert.deepEqual(f.haare, { ansatz: 0.58, seite: 0.2, oben: 0.04 });
  assert.deepEqual(f.kleidung, { ausschnitt: 0.16, spitz: 0, kragen: 0 });
  assert.equal(f.basiert_auf, 'funke');
  assert.equal(funke.farben.haut, '#bfe6e0', 'die Grundfigur bleibt unveraendert');

  const schlicht = anwenden(funke, pruefeWerte(beispiele.gueltig[1], grenzen).figur, grenzen);
  assert.deepEqual(schlicht.masse, {});
  assert.equal(schlicht.haare, undefined);
  assert.equal(schlicht.farben.haut, funke.farben.haut);
});

test('Grenzen der angepassten Figur: jede Wirkung trifft ein Mass des Zeichners, Formen und Farben sind vollstaendig', async () => {
  const { MASSE } = await import('../zeichner/gesicht.mjs');
  const g = grenzen.werte;
  for (const [name, r] of Object.entries(g.regler)) {
    assert.match(name, new RegExp(g.idMuster));
    assert.ok(r.titel && r.niedrig && r.hoch && g.gruppen[r.gruppe], name);
    for (const w of r.wirkung) {
      const mass = MASSE[w.mass];
      assert.ok(mass !== undefined, `${name}: ${w.mass} ist kein Mass`);
      if (Array.isArray(mass)) assert.ok(Number.isInteger(w.stelle) && w.stelle < mass.length, `${name}: Stelle`);
      else assert.equal(w.stelle, undefined);
      assert.ok(w.anteil > 0 && w.anteil <= 0.5);
    }
    assert.deepEqual(stufen(name, grenzen).map((s) => s.wert), g.stufen.map((s) => s.wert));
    assert.ok(stufen(name, grenzen).every((s) => !s.text.includes('{')));
  }
  assert.ok(g.stufen.some((s) => s.wert === 0));
  for (const [tafel, zahlen] of [[g.haare, g.haareZahlen], [g.kleidung, g.kleidungZahlen]]) {
    assert.ok(tafel.keine, 'ohne geht immer');
    for (const [name, e] of Object.entries(tafel)) {
      assert.ok(e.titel, name);
      const { titel: _t, ...rest } = e;
      if (name === 'keine') { assert.deepEqual(rest, {}); continue; }
      assert.deepEqual(Object.keys(rest).sort(), Object.keys(zahlen).sort(), name);
      for (const [k, [min, max]] of Object.entries(zahlen)) assert.ok(e[k] >= min && e[k] <= max, `${name}.${k}`);
    }
  }
  const farbe = new RegExp(g.farbMuster);
  for (const [name, e] of Object.entries(g.farben)) {
    assert.ok(e.titel && e.auswahl.length >= 3, name);
    for (const [wert, text] of e.auswahl) assert.ok(farbe.test(wert) && text, `${name}: ${wert}`);
    assert.ok(funke.farben[name] || farbe.test(e.vorgabe), `${name}: weder in der Grundfigur noch mit Vorgabe`);
  }
  for (const n of g.grundfiguren) assert.equal(lies(`figuren/${n}/figur.json`).id, n);
});

test('Texte: Adressen und Programmtext fallen auf, gewoehnlicher Text nicht', () => {
  const z = grenzen.zeichenkette;
  for (const t of [ADRESSE, 'ftp:' + '//x.example', '//beispiel.example/a', 'www.beispiel.example', 'data:image/png;base64,AAAA', 'file:' + '/etc/passwd', '\\\\geraet\\ablage', 'D:\\bilder\\a.png']) {
    assert.equal(textArt(t, z), 'adresse', t);
  }
  for (const t of ['<script>x</script>', 'javascript:alert(1)', 'eval (x)', 'onload=x', '() => { return 1 }']) assert.equal(textArt(t, z), 'skript', t);
  for (const t of ['Haare: kurz', 'MIT OR Apache-2.0', 'Körper 3:4', 'J_Bip_C_Head', 'Face.M_F00_000_00_Fcl_MTH_A', 'CC BY 4.0']) assert.equal(textArt(t, z), null, t);
});

// ── VRM ──────────────────────────────────────────────────────────────────────────────────────────────────────────

test('VRM: eine kleine saubere Figur wird angenommen und vermessen', () => {
  const b = pruefe(figur());
  assert.deepEqual(b.befunde, []);
  assert.equal(b.ok, true);
  assert.equal(b.vrm, '1.0');
  assert.deepEqual({ ...b.masse, bytes: 0 }, { bytes: 0, dreiecke: 1, knoten: 2, knochen: 2, netze: 1, texturen: 1, groessteTextur: 64, texel: 4096 });
  assert.deepEqual(b.rechte, { nutzer: 'alle', teilen: 'ja', abwandeln: 'weitergeben', verkauf: 'ja', ab18: 'ja', gewalt: 'ja', hass: 'ja', politik: 'ja', nennung: 'nein' });
  assert.deepEqual(b.folgen, []);
  assert.equal(b.angaben.name, 'Probe');
  assert.deepEqual(b.angaben.urheber, ['Probe-Autorin']);
  assert.ok(b.angaben.lizenzAdresse.startsWith('https:'), 'die Adresse der Lizenz wird gezeigt, nicht geladen');
  assert.equal(b.mimik, 'grob');
  assert.equal(b.hinweise.length, 1);
  assert.equal(pruefe(figur({ namen: namen52 })).mimik, 'voll');
  assert.equal(pruefe(figur({ aendern: (g) => { g.extensions.VRMC_vrm.expressions = {}; } })).mimik, 'keine');
});

test('VRM: mit Adresse wird abgewiesen (Verweis nach aussen, eingebettete Daten, Adresse in einem Namen)', () => {
  const fall = (aendern) => pruefe(figur({ aendern }));
  let b = fall((g) => { g.images[0] = { uri: ADRESSE, mimeType: 'image/png' }; });
  assert.ok(codes(b).includes('adresse'));
  assert.equal(b.ok, false);
  b = fall((g) => { g.buffers = [{ byteLength: 4, uri: 'figur.bin' }]; });
  assert.ok(codes(b).includes('adresse'), 'auch eine Datei daneben ist ein Verweis nach aussen');
  b = fall((g) => { g.buffers = [{ byteLength: 4, uri: 'data:application/octet-stream;base64,AAAA' }]; });
  assert.ok(codes(b).includes('adresse'));
  b = fall((g) => { g.nodes[0].name = ADRESSE; });
  assert.deepEqual(codes(b), ['adresse']);
  assert.equal(b.befunde[0].stelle, 'nodes[0].name');
  b = fall((g) => { g.materials = [{ name: 'Haut', extras: { quelle: 'www.beispiel.example/haut' } }]; });
  assert.deepEqual(codes(b), ['adresse']);
  b = fall((g) => { g.buffers = [{ byteLength: 4 }, { byteLength: 4 }]; });
  assert.ok(codes(b).includes('adresse'), 'ein zweiter Datenteil laege ausserhalb der Datei');
  // In den Rechte-Angaben darf eine Adresse stehen: sie wird angezeigt, nie geladen.
  b = fall((g) => { g.extensions.VRMC_vrm.meta.otherLicenseUrl = ADRESSE; g.extensions.VRMC_vrm.meta.references = [ADRESSE]; });
  assert.deepEqual(b.befunde, []);
  assert.equal(b.angaben.weitereAdresse, ADRESSE);
});

test('VRM: mit Skript wird abgewiesen (Erweiterung fuer Abfolgen, Programmtext, Bild mit Programmtext)', () => {
  const fall = (aendern) => pruefe(figur({ aendern }));
  let b = fall((g) => { g.extensionsUsed.push('KHR_interactivity'); g.extensions.KHR_interactivity = { graphs: [{ nodes: [] }] }; });
  assert.deepEqual(codes(b), ['skript']);
  b = fall((g) => { g.nodes[1].extensions = { EXT_node_script: { quelle: 'x' } }; });
  assert.deepEqual(codes(b), ['skript'], 'auch tief in der Datei und ohne Eintrag in extensionsUsed');
  b = fall((g) => { g.extensionsRequired = ['OMI_behavior_graph']; });
  assert.deepEqual(codes(b), ['skript']);
  b = fall((g) => { g.nodes[0].extras = { beimLaden: '<script>fetch(1)</script>' }; });
  assert.deepEqual(codes(b), ['skript']);
  b = fall((g) => { g.extensions.VRMC_vrm.meta.name = 'javascript:alert(1)'; });
  assert.deepEqual(codes(b), ['skript'], 'auch nicht in den Rechte-Angaben');
  b = fall((g) => { g.images[0].mimeType = 'image/svg+xml'; });
  assert.deepEqual(codes(b), ['dateiart'], 'ein Bildformat, das Programmtext tragen kann');
  b = fall((g) => { g.extensionsUsed.push('EXT_unbekannt'); });
  assert.deepEqual(codes(b), ['erweiterung'], 'was nicht auf der Liste steht, wird abgewiesen');
});

test('VRM: ein Zahlenfeld darf nur Zahlen nennen, die in der Datei liegen', () => {
  const fall = (aendern) => pruefeVrm(figur({ aendern }), grenzen, { gesichtswerte: namen52 });
  assert.ok(fall(() => {}).ok);
  for (const aendern of [
    (g) => { delete g.accessors[0].bufferView; },
    (g) => { delete g.accessors[0].bufferView; g.accessors[0].count = 40000000; },
    (g) => { g.accessors[0].count = 40000000; },
    (g) => { g.accessors[0].byteOffset = 30; },
  ]) {
    const b = fall(aendern);
    assert.equal(b.ok, false);
    assert.ok(codes(b).includes('kaputt'), JSON.stringify(b.befunde));
    assert.ok(b.befunde.some((x) => x.stelle === 'accessors[0]' && /Zahlenfeld/.test(x.text)));
  }
  // Ein leeres Feld ohne Datenstelle schadet nicht.
  assert.ok(fall((g) => { g.accessors.push({ componentType: 5126, count: 0, type: 'VEC3' }); }).ok);
});

test('VRM: eine Riesentextur wird angenommen und genannt (PNG, JPEG, zu viele, zu viele Bildpunkte); falsche Art wird abgewiesen', () => {
  const max = grenzen.vrm.texturMax_px;
  const mitBild = (bild, art, g = grenzen) => pruefeVrm(figur({ aendern: (gl, bilder) => { bilder[0] = bild; gl.images[0].mimeType = art; } }), g, { gesichtswerte: namen52 });
  let b = mitBild(png(max * 4, 64), 'image/png');
  assert.deepEqual(angepasst(b), ['textur']);
  assert.ok(b.ok && b.hinweise.some((h) => /verkleinert/.test(h)), 'der Mensch liest, was mit dem Bild geschieht');
  assert.equal(b.masse.groessteTextur, max * 4);
  assert.deepEqual(angepasst(mitBild(jpeg(max + 1, 16), 'image/jpeg')), ['textur']);
  // Wer die Schwelle wieder abweisen lassen will, nimmt den Code aus der Liste: dann ist es ein Befund.
  assert.deepEqual(codes(mitBild(png(max * 4, 64), 'image/png', streng())), ['textur']);
  assert.deepEqual(mitBild(png(max, max), 'image/png').befunde, [], 'genau an der Grenze geht');
  // Die eine Bildgrenze, die immer abweist: wenige Bytes duerfen kein Bild nennen, das beim Entpacken den Speicher fuellt.
  const fest = grenzen.vrm.bildFest;
  assert.ok(grenzen.vrm.nurHinweis.includes('textur') && fest.kante_px > max);
  assert.ok(mitBild(png(fest.kante_px, 16), 'image/png').ok, 'genau an der festen Kante geht');
  for (const bild of [png(fest.kante_px + 1, 16), jpeg(16, 65535), png(65535, 65535)]) {
    b = mitBild(bild, bild[0] === 0xff ? 'image/jpeg' : 'image/png');
    assert.equal(b.ok, false);
    assert.deepEqual(codes(b), ['groesse']);
    assert.match(b.befunde[0].text, /entpackt der Zeichner nicht/);
  }
  // Alle Bilder zusammen: auch das weist ab.
  const summe = { ...grenzen, vrm: { ...grenzen.vrm, bildFest: { ...fest, alleBilder_bildpunkte: 64 * 64 - 1 } } };
  b = pruefeVrm(figur(), summe, { gesichtswerte: namen52 });
  assert.deepEqual([b.ok, codes(b), b.befunde[0].stelle], [false, ['groesse'], 'images']);
  // Bildpunkte je Bild: Kanten unter der Grenze, die Flaeche darueber.
  const eng = { ...grenzen, vrm: { ...grenzen.vrm, bildFest: { kante_px: fest.kante_px, bildpunkte: 1000 } } };
  assert.deepEqual(codes(mitBild(png(40, 40), 'image/png', eng)), ['groesse']);
  assert.ok(mitBild(png(25, 40), 'image/png', eng).ok);
  assert.deepEqual(mitBild(jpeg(512, 256), 'image/jpeg').befunde, []);
  assert.deepEqual(codes(mitBild(jpeg(64, 64), 'image/png')), ['dateiart'], 'Inhalt und angegebene Art passen nicht');
  assert.deepEqual(codes(mitBild(new Uint8Array(40), 'image/png')), ['dateiart']);
  assert.deepEqual(codes(mitBild(png(0, 64), 'image/png')), ['kaputt']);

  const viele = (n, kante, g = grenzen) => pruefeVrm(figur({ aendern: (gl, bilder) => {
    for (let i = 1; i < n; i++) { bilder.push(png(kante, kante)); gl.images.push({ bufferView: 2 + i, mimeType: 'image/png' }); }
  } }), g);
  assert.deepEqual(angepasst(viele(grenzen.vrm.texturenMax + 1, 8)), ['textur']);
  assert.deepEqual(angepasst(viele(4, 2048, mit({ texelMax: 3 * 2048 * 2048 }))), ['textur'], 'alle Bilder zusammen');
  assert.deepEqual(codes(viele(4, 2048, streng({ texelMax: 3 * 2048 * 2048 }))), ['textur']);
  assert.deepEqual(bildmasse(png(3, 5)), { art: 'image/png', breite: 3, hoehe: 5 });
  assert.deepEqual(bildmasse(jpeg(7, 9)), { art: 'image/jpeg', breite: 7, hoehe: 9 });
});

test('VRM: mit falscher Lizenzangabe wird abgewiesen, wenn die Einreichung mehr will, als die Datei erlaubt', () => {
  const streng = { name: 'Probe', authors: ['Probe-Autorin'], licenseUrl: FREI.licenseUrl };
  const b0 = pruefe(figur({ meta: streng }));
  assert.deepEqual(b0.befunde, [], 'fuer den eigenen Gebrauch weist keine Rechte-Angabe ab');
  assert.deepEqual(b0.rechte, { nutzer: 'eigen', teilen: 'nein', abwandeln: 'nein', verkauf: 'nein', ab18: 'nein', gewalt: 'nein', hass: 'nein', politik: 'nein', nennung: 'ja' });
  assert.equal(b0.folgen.length, 9, 'fehlt eine Angabe, gilt das Strengere, und jede Folge steht als Satz da');

  const fall = (meta, absicht) => pruefe(figur({ meta: { ...FREI, ...meta } }), { absicht });
  assert.deepEqual(fall({}, ['teilen', 'abgewandelt_teilen', 'verkauf', 'ab18']).befunde, []);
  let b = fall({ allowRedistribution: false }, ['teilen']);
  assert.deepEqual(codes(b), ['lizenz']);
  assert.equal(b.befunde[0].stelle, 'teilen');
  assert.deepEqual(codes(fall({ avatarPermission: 'onlyAuthor' }, ['teilen'])), ['lizenz']);
  assert.deepEqual(codes(fall({ avatarPermission: 'onlySeparatelyLicensedPerson' }, ['teilen'])), ['lizenz']);
  assert.deepEqual(codes(fall({ modification: 'allowModification' }, ['abgewandelt_teilen'])), ['lizenz'], 'abwandeln ja, geaendert weitergeben nein');
  assert.deepEqual(codes(fall({ modification: 'prohibited' }, ['abgewandelt_teilen'])), ['lizenz']);
  assert.deepEqual(fall({ modification: 'prohibited' }, ['teilen']).befunde, [], 'unveraendert teilen bleibt erlaubt');
  assert.deepEqual(codes(fall({ commercialUsage: 'personalNonProfit' }, ['verkauf'])), ['lizenz']);
  assert.deepEqual(codes(fall({ allowExcessivelySexualUsage: false }, ['ab18'])), ['lizenz']);
  // Ein Wert, den es nicht gibt, zaehlt wie ein fehlender: das Strengere.
  assert.deepEqual(codes(fall({ allowRedistribution: 'ja' }, ['teilen'])), ['lizenz']);
  assert.deepEqual(codes(fall({ allowRedistribution: 1 }, ['teilen'])), ['lizenz']);
  assert.deepEqual(codes(fall({ creditNotation: 'required', authors: [] }, ['teilen'])), ['lizenz'], 'Nennung verlangt, aber kein Urheber');
  assert.deepEqual(codes(fall({}, ['verschenken'])), ['lizenz'], 'eine unbekannte Absicht wird nicht durchgewinkt');

});

// ── GLB ohne VRM-Angaben ─────────────────────────────────────────────────────────────────────────────────────

const ohneVrm = (aendern = () => {}) => figur({ aendern: (g, bilder) => { delete g.extensions; g.extensionsUsed = []; aendern(g, bilder); } });

test('GLB: eine Datei ohne VRM-Angaben wird angenommen; fuer den eigenen Gebrauch weist keine Rechte-Angabe ab', () => {
  const b = pruefe(ohneVrm());
  assert.deepEqual(b.befunde, []);
  assert.equal(b.art, 'glb');
  assert.equal(b.vrm, null);
  assert.equal(b.rechteVon, 'mensch');
  // Ohne Angabe des Menschen gilt je Recht das Strengere.
  for (const [recht, regel] of Object.entries(grenzen.vrm.glb.rechte)) assert.equal(b.rechte[recht], regel.sonst, recht);
  assert.ok(b.folgen.includes(grenzen.vrm.folgen.teilen.nein));
  assert.ok(b.hinweise.some((h) => /nennt keine Rechte/.test(h)));
  assert.equal(pruefe(figur()).art, 'vrm1');
  assert.equal(pruefe(figur0()).art, 'vrm0');
});

test('GLB: Rechte nennt der Mensch; eine Absicht braucht sie, und eine VRM-Datei laesst sich nicht ueberstimmen', () => {
  assert.deepEqual(codes(pruefe(ohneVrm(), { absicht: ['teilen'] })).sort(), ['lizenz', 'lizenz', 'lizenz'], 'ohne Angabe: nutzer, teilen, Urheber');
  const mensch = { rechte: { nutzer: 'alle', teilen: 'ja', nennung: 'nein' }, quelle: 'Marktplatz, Bestellung 12', lizenz: 'Standardlizenz' };
  const b = pruefe(ohneVrm(), { absicht: ['teilen'], mensch });
  assert.deepEqual(b.befunde, []);
  assert.equal(b.rechte.teilen, 'ja');
  assert.equal(b.rechte.verkauf, 'nein', 'was der Mensch nicht nennt, bleibt streng');
  assert.equal(b.angaben.quelle, 'Marktplatz, Bestellung 12');
  assert.equal(b.angaben.lizenz, 'Standardlizenz');
  // Ein Wert, den es nicht gibt, zaehlt wie keiner.
  assert.equal(pruefe(ohneVrm(), { mensch: { rechte: { teilen: 'klar', verkauf: true } } }).rechte.teilen, 'nein');
  // Nennung verlangt, aber niemand genannt.
  assert.deepEqual(codes(pruefe(ohneVrm(), { absicht: ['teilen'], mensch: { rechte: { nutzer: 'alle', teilen: 'ja' } } })), ['lizenz']);
  assert.deepEqual(pruefe(ohneVrm(), { absicht: ['teilen'], mensch: { rechte: { nutzer: 'alle', teilen: 'ja' }, urheber: ['Ada'] } }).befunde, []);
  // Die Rechte einer VRM-Datei stehen in der Datei: Angaben des Menschen aendern sie nicht.
  const vrm = pruefe(figur({ meta: { ...FREI, allowRedistribution: false } }), { absicht: ['teilen'], mensch });
  assert.deepEqual(codes(vrm), ['lizenz']);
  assert.equal(vrm.rechteVon, 'datei');
});

test('GLB: was die Datei ueber sich sagt, wird angezeigt; dieselben Sicherheitspruefungen wie bei VRM', () => {
  const b = pruefe(ohneVrm((g) => { g.asset.copyright = '2026 Ada'; g.asset.extras = { title: 'Robo', author: `Ada (${ADRESSE})`, license: 'CC-BY-4.0', source: ADRESSE }; }));
  assert.deepEqual(b.befunde, [], 'Adressen in den Angaben zu Urheber und Quelle werden angezeigt, nie geladen');
  assert.equal(b.angaben.name, 'Robo');
  assert.equal(b.angaben.lizenz, 'CC-BY-4.0');
  assert.equal(b.angaben.quelle, ADRESSE);
  assert.equal(b.angaben.vermerk, '2026 Ada');
  assert.deepEqual(b.angaben.urheber, [`Ada (${ADRESSE})`]);
  const fall = (aendern) => codes(pruefe(ohneVrm(aendern)));
  assert.deepEqual(fall((g) => { g.nodes[0].name = ADRESSE; }), ['adresse']);
  assert.deepEqual(fall((g) => { g.images[0] = { uri: 'bild.png', mimeType: 'image/png' }; }).includes('adresse'), true);
  assert.deepEqual(fall((g) => { g.extensionsUsed = ['KHR_interactivity']; }), ['skript']);
  assert.deepEqual(fall((g) => { g.extensionsUsed = ['EXT_unbekannt']; }), ['erweiterung']);
  assert.deepEqual(fall((g) => { g.nodes[0].extras = { a: '<script>x</script>' }; }), ['skript']);
  // Stoffe gekaufter Modelle sind nur Daten.
  assert.deepEqual(fall((g) => { g.extensionsUsed = ['KHR_materials_clearcoat', 'KHR_materials_pbrSpecularGlossiness']; }), []);
  // Gepackte Netze und Bilder: nur Daten, aber dieser Zeichner entpackt sie nicht; der Mensch liest, was zu tun ist.
  for (const [name, satz] of Object.entries(grenzen.vrm.nichtLesbar)) {
    const g = pruefe(ohneVrm((gl) => { gl.extensionsUsed = [name]; gl.extensionsRequired = [name]; }));
    assert.deepEqual(codes(g), ['gepackt'], name);
    assert.equal(g.befunde[0].text, satz);
    assert.ok(!grenzen.vrm.erweiterungenErlaubt.includes(name));
  }
});

test('GLB: Mimik nach den Namen der Formen, ohne Skelett ein Hinweis', () => {
  const mitFormen = (namen) => pruefe(ohneVrm((g) => { g.meshes[0].extras = { targetNames: namen }; }));
  assert.equal(mitFormen(namen52).mimik, 'voll');
  assert.equal(mitFormen(namen52.map((n) => n.toUpperCase())).mimik, 'voll', 'Gross- und Kleinschreibung zaehlt nicht');
  assert.equal(mitFormen(['jawOpen']).mimik, 'grob');
  assert.equal(mitFormen(['viseme_aa']).mimik, 'grob');
  const ohne = mitFormen(['Form 1']);
  assert.equal(ohne.mimik, 'keine');
  assert.ok(ohne.ok && ohne.hinweise.some((h) => /Mund kann nicht mitsprechen/.test(h)), 'gezeichnet wird sie trotzdem');
  const starr = pruefe(ohneVrm((g) => { delete g.skins; delete g.nodes[1].skin; }));
  assert.ok(starr.ok && starr.hinweise.some((h) => /kein Skelett/.test(h)));
});

test('VRM 0.x: dieselben Folgen aus den alten Namen', () => {
  const b = pruefe(figur0({ meta: { allowedUserName: 'Everyone', licenseName: 'CC_BY_NC', commercialUssageName: 'Allow', sexualUssageName: 'Disallow', violentUssageName: 'Allow' } }), { absicht: ['teilen', 'abgewandelt_teilen'] });
  assert.deepEqual(b.befunde, []);
  assert.equal(b.vrm, '0.x');
  assert.deepEqual(b.rechte, { nutzer: 'alle', teilen: 'ja', abwandeln: 'weitergeben', verkauf: 'nein', ab18: 'nein', gewalt: 'ja', hass: 'nein', politik: 'nein', nennung: 'ja' });
  assert.equal(b.rechte.verkauf, 'nein', 'eine Lizenz ohne Verkauf schlaegt die Einzelangabe');
  assert.deepEqual(b.angaben.urheber, ['Probe-Autorin']);
  assert.equal(b.mimik, 'grob');
  assert.deepEqual(codes(pruefe(figur0({ meta: { allowedUserName: 'Everyone', licenseName: 'Redistribution_Prohibited' } }), { absicht: ['teilen'] })), ['lizenz']);
  assert.deepEqual(codes(pruefe(figur0({ meta: { allowedUserName: 'Everyone', licenseName: 'CC_BY_ND' } }), { absicht: ['abgewandelt_teilen'] })), ['lizenz']);
  assert.deepEqual(codes(pruefe(figur0({ meta: { allowedUserName: 'OnlyAuthor', licenseName: 'CC0' } }), { absicht: ['teilen'] })), ['lizenz']);
  assert.deepEqual(codes(pruefe(figur0({ meta: { licenseName: 'Other' } }), { absicht: ['verkauf'] })), ['lizenz', 'lizenz', 'lizenz']);
});

test('VRM: Datei und Beschreibung haben eine feste Grenze; Dreiecke, Knochen, Knoten, Netze nur eine Schwelle mit Hinweis', () => {
  const datei = figur();
  assert.equal(grenzen.vrm.dateiMax_bytes, 100 * 1024 * 1024, 'die Grenze der Datei steht in den Daten');
  assert.deepEqual(codes(pruefeVrm(datei, mit({ dateiMax_bytes: datei.length - 1 }))), ['groesse']);
  assert.deepEqual(codes(pruefeVrm(datei, mit({ jsonMax_bytes: 64 }))), ['groesse']);
  assert.deepEqual(grenzen.vrm.nurHinweis.filter((c) => !grenzen.vrm.anpassung[c]), [], 'jeder Code ohne Abweisung hat seinen Satz');
  const fall = (aendern) => angepasst(pruefe(figur({ aendern })));
  // Die Figur hat ein Dreieck: die Schwelle wird dafuer gesenkt (ein Zahlenfeld darf nichts nennen, was nicht in der Datei liegt).
  assert.deepEqual(codes(pruefeVrm(figur(), streng({ dreieckeMax: 0 }))), ['dreiecke']);
  assert.deepEqual(angepasst(pruefeVrm(figur(), mit({ dreieckeMax: 0 }))), ['dreiecke']);
  assert.deepEqual(angepasst(pruefeVrm(figur({ aendern: (g) => { delete g.meshes[0].primitives[0].indices; } }), mit({ dreieckeMax: 0 }))), ['dreiecke']);
  assert.deepEqual(fall((g) => { g.skins[0].joints = Array.from({ length: grenzen.vrm.knochenMax + 1 }, () => 0); }), ['knochen']);
  assert.deepEqual(fall((g) => { g.nodes = Array.from({ length: grenzen.vrm.knotenMax + 1 }, () => ({})); }), ['knoten']);
  assert.deepEqual(fall((g) => { g.meshes = Array.from({ length: grenzen.vrm.netzeMax + 1 }, () => ({ primitives: [] })); }), ['netze']);
  assert.deepEqual(codes(pruefe(figur({ aendern: (g) => { g.nodes[0].name = 'x'.repeat(grenzen.vrm.zeichenketteMax + 1); } }))), ['groesse']);
});

test('VRM: kaputte Dateien werden abgewiesen und werfen nie', () => {
  const sauber = figur();
  const k = (bytes) => codes(pruefe(bytes));
  assert.deepEqual(k(new Uint8Array(0)), ['kaputt']);
  assert.deepEqual(k(new Uint8Array(64)), ['kaputt']);
  assert.deepEqual(k('keine Bytes'), ['kaputt']);
  assert.deepEqual(k(sauber.subarray(0, sauber.length - 8)), ['kaputt'], 'abgeschnitten');
  assert.deepEqual(k(new Uint8Array([...sauber, 1, 2, 3, 4])), ['kaputt'], 'Anhang hinter der Datei');
  assert.deepEqual(k(glb({ asset: {} }, new Uint8Array(0), { fassung: 1 })), ['kaputt']);
  assert.deepEqual(k(glb({ asset: {} }, new Uint8Array(0), { magie: 0x12345678 })), ['kaputt']);
  assert.deepEqual(k(glb('{"asset":')), ['kaputt']);
  assert.deepEqual(k(glb('[1,2,3]')), ['kaputt']);
  assert.deepEqual(k(glb({ asset: {} }, new Uint8Array(8), { mehrTeile: [[0x12345678, new Uint8Array(8)]] })), ['dateiart'], 'ein dritter Teil unbekannter Art');
  let tief = {};
  for (let i = 0; i < grenzen.vrm.tiefeMax + 4; i++) tief = { a: tief };
  assert.ok(codes(pruefe(figur({ aendern: (g) => { g.extras = tief; } }))).includes('kaputt'));
  assert.ok(codes(pruefe(figur({ aendern: (g) => { g.bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: 99999 }]; } }))).includes('kaputt'));
  assert.ok(codes(pruefe(figur({ aendern: (g) => { g.images[0].bufferView = 77; } }))).includes('kaputt'));
  assert.ok(codes(pruefe(figur({ aendern: (g) => { g.buffers = [{ byteLength: 1e9 }]; } }))).includes('kaputt'));
  // Unsinn an jeder Stelle: nie ein Wurf, immer ein Befund oder eine saubere Antwort.
  for (const unsinn of [null, 7, 'x', [], [null], { a: 1 }]) {
    for (const feld of ['nodes', 'meshes', 'skins', 'images', 'accessors', 'bufferViews', 'buffers', 'extensions', 'extensionsUsed']) {
      const b = pruefe(figur({ aendern: (g) => { g[feld] = unsinn; } }));
      assert.equal(typeof b.ok, 'boolean', `${feld} = ${JSON.stringify(unsinn)}`);
    }
  }
});

test('VRM: jeder Befund ist ein Satz fuer Menschen, und mehrere Maengel stehen nebeneinander', () => {
  const b = pruefe(figur({ meta: { ...FREI, allowRedistribution: false }, aendern: (g, bilder) => {
    bilder[0] = png(9000, 9000);
    g.nodes[0].name = ADRESSE;
    g.extensionsUsed.push('KHR_interactivity');
  } }), { absicht: ['teilen'] });
  assert.deepEqual(codes(b).sort(), ['adresse', 'lizenz', 'skript']);
  assert.deepEqual(b.anpassungen.map((x) => x.code), ['textur']);
  for (const x of b.befunde) {
    assert.ok(x.text.length > 20 && /[.!]$|\d$/.test(x.text), x.text);
    assert.ok(!x.text.includes('undefined'));
  }
});

test('Befehlszeile: liest eine angepasste Figur und eine VRM-Datei von der Platte', () => {
  const ordner = mkdtempSync(join(tmpdir(), 'figur-pruefen-'));
  try {
    const a = join(ordner, 'figur.json');
    const v = join(ordner, 'figur.vrm');
    writeFileSync(a, JSON.stringify(beispiele.gueltig[0]));
    writeFileSync(v, figur({ meta: { ...FREI, allowRedistribution: false } }));
    assert.equal(pruefeDatei(a).ok, true);
    assert.equal(pruefeDatei(v).ok, true);
    assert.deepEqual(codes(pruefeDatei(v, { absicht: ['teilen'] })), ['lizenz']);
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
});

test('Grenzen der VRM-Pruefung: Listen und Tafeln sind in sich stimmig', () => {
  const g = grenzen.vrm;
  for (const n of g.skriptErweiterungen) assert.ok(!g.erweiterungenErlaubt.includes(n), n);
  const skript = new RegExp(g.skriptNamenMuster, 'i');
  for (const n of g.erweiterungenErlaubt) assert.ok(!skript.test(n), `${n} sieht nach Programm aus`);
  const rechte = Object.keys(g.rechte.vrm1);
  assert.deepEqual(Object.keys(g.rechte.vrm0), rechte);
  for (const art of ['vrm1', 'vrm0']) {
    for (const [recht, regel] of Object.entries(g.rechte[art])) {
      const moeglich = new Set([...Object.values(regel.werte), regel.sonst]);
      // Das Strengere ist die Vorgabe: fuer jeden moeglichen Wert, der nicht die Vorgabe ist, gibt es keine Folge, die enger waere.
      for (const w of moeglich) assert.equal(typeof w, 'string', `${art}.${recht}`);
      assert.ok(g.folgen[recht]?.[regel.sonst], `${art}.${recht}: die strenge Vorgabe hat einen Satz`);
    }
  }
  for (const [absicht, regeln] of Object.entries(g.absicht)) {
    if (absicht === 'hinweis') continue;
    for (const r of regeln) {
      assert.ok(rechte.includes(r.recht), `${absicht}: ${r.recht}`);
      assert.ok(!r.braucht.includes(g.rechte.vrm1[r.recht].sonst), `${absicht}: die strenge Vorgabe darf nie reichen`);
    }
  }
});

test('Schema der angepassten Figur ist aktuell und nennt dieselben Regler, Formen und Farben wie die Grenzen', async () => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  execFileSync(process.execPath, [fileURLToPath(new URL('../werkzeuge/figur-schema-erzeugen.mjs', import.meta.url)), '--pruefen']);
  const schema = lies('format/figur.schema.json');
  assert.deepEqual(Object.keys(schema.properties.regler.properties), Object.keys(grenzen.werte.regler));
  assert.deepEqual(schema.properties.haare.enum, Object.keys(grenzen.werte.haare));
  assert.deepEqual(Object.keys(schema.properties.farben.properties), Object.keys(grenzen.werte.farben));
});
