// Pruefer fuer Figurdateien: VRM 1.0, VRM 0.x und glTF binaer ohne VRM-Angaben (GLB). Reine Datenpruefung: die Datei wird gelesen, vermessen und
// beurteilt, nie ausgefuehrt, nie gezeichnet, und es wird nichts geladen. Der Pruefer laeuft ueberall, wo es
// Uint8Array, DataView und TextDecoder gibt.
//
// Alle Grenzen und Listen kommen als Wert herein (daten/figur-grenzen.json); in diesem Code steht keine.

import { textArt } from './werte.mjs';

const MAGIE = 0x46546c67; // "glTF"
const TEIL_JSON = 0x4e4f534a;
const TEIL_BIN = 0x004e4942;
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const liste = (v) => (Array.isArray(v) ? v : []);
const ganz = (v) => Number.isInteger(v) && v >= 0;

/** Breite und Hoehe eines PNG- oder JPEG-Bildes aus seinem Kopf; `null`, wenn es keines von beiden ist. */
export function bildmasse(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && d.getUint32(0) === 0x89504e47 && d.getUint32(4) === 0x0d0a1a0a && d.getUint32(12) === 0x49484452) {
    return { art: 'image/png', breite: d.getUint32(16), hoehe: d.getUint32(20) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i += 1; continue; }
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
      const laenge = d.getUint16(i + 2);
      if (laenge < 2) return null;
      // Bildkopf: C0 bis CF ohne C4 (Tabellen), C8 (reserviert) und CC (Rechenart).
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { art: 'image/jpeg', breite: d.getUint16(i + 7), hoehe: d.getUint16(i + 5) };
      }
      i += 2 + laenge;
    }
  }
  return null;
}

function zerlege(bytes, g, nein) {
  if (bytes.length < 20) return nein('kaputt', '', 'Die Datei ist zu kurz für eine Figurdatei.');
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (d.getUint32(0, true) !== MAGIE) return nein('kaputt', '', 'Die Datei ist keine binäre glTF-Datei (VRM).');
  if (d.getUint32(4, true) !== 2) return nein('kaputt', '', 'Nur glTF 2 wird gelesen.');
  if (d.getUint32(8, true) !== bytes.length) return nein('kaputt', '', 'Die Datei ist abgeschnitten oder trägt Anhänge: ihre Länge stimmt nicht mit der Angabe im Kopf.');
  let ort = 12;
  let json = null;
  let bin = null;
  let nr = 0;
  while (ort + 8 <= bytes.length) {
    const laenge = d.getUint32(ort, true);
    const art = d.getUint32(ort + 4, true);
    const ab = ort + 8;
    if (ab + laenge > bytes.length) return nein('kaputt', '', 'Ein Teil der Datei reicht über ihr Ende hinaus.');
    if (nr === 0 && art !== TEIL_JSON) return nein('kaputt', '', 'Der erste Teil der Datei ist nicht die Beschreibung.');
    if (nr === 0) json = bytes.subarray(ab, ab + laenge);
    else if (nr === 1 && art === TEIL_BIN) bin = bytes.subarray(ab, ab + laenge);
    else return nein('dateiart', '', 'Die Datei enthält einen Teil unbekannter Art.');
    ort = ab + laenge;
    nr += 1;
  }
  if (ort !== bytes.length || !json) return nein('kaputt', '', 'Die Teile der Datei füllen sie nicht genau aus.');
  if (json.length > g.jsonMax_bytes) return nein('groesse', '', `Die Beschreibung in der Datei ist größer als ${g.jsonMax_bytes} Bytes.`);
  let gltf;
  try {
    gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    return nein('kaputt', '', 'Die Beschreibung in der Datei ist kein lesbares JSON.');
  }
  if (!istObjekt(gltf)) return nein('kaputt', '', 'Die Beschreibung in der Datei ist kein Objekt.');
  return { gltf, bin: bin ?? new Uint8Array(0) };
}

/** Geht durch alle Texte der Beschreibung: Adressen, Programmtext, Tiefe, Laenge, Verweise `uri`, Erweiterungen. */
function durchsuche(gltf, grenzen, nein) {
  const g = grenzen.vrm;
  const erweiterungen = new Set();
  const gemeldet = new Set();
  const einmal = (code, stelle, text) => {
    if (gemeldet.has(`${code}:${stelle}`)) return;
    gemeldet.add(`${code}:${stelle}`);
    nein(code, stelle, text);
  };
  const gang = (v, pfad, tiefe, frei) => {
    if (tiefe > g.tiefeMax) return einmal('kaputt', pfad, `Die Beschreibung ist tiefer verschachtelt als ${g.tiefeMax} Ebenen.`);
    if (typeof v === 'string') {
      if (v.length > g.zeichenketteMax) return einmal('groesse', pfad, `Ein Text ist länger als ${g.zeichenketteMax} Zeichen.`);
      const art = textArt(v, grenzen.zeichenkette);
      if (art === 'skript') einmal('skript', pfad, 'Ein Text der Datei enthält Programmtext.');
      else if (art === 'adresse' && !frei) einmal('adresse', pfad, 'Ein Text der Datei nennt eine Adresse.');
      return undefined;
    }
    if (Array.isArray(v)) return v.forEach((x, i) => gang(x, `${pfad}[${i}]`, tiefe + 1, frei));
    if (!istObjekt(v)) return undefined;
    for (const [k, x] of Object.entries(v)) {
      const p = pfad ? `${pfad}.${k}` : k;
      if (k === 'uri') einmal('adresse', p, 'Die Datei verweist auf Inhalte außerhalb ihrer selbst. Alles muss in der Datei liegen.');
      else if (k === 'extensions' && istObjekt(x)) {
        Object.keys(x).forEach((n) => erweiterungen.add(n));
        gang(x, p, tiefe + 1, frei);
      } else gang(x, p, tiefe + 1, frei || g.adressfelder.includes(k));
    }
    return undefined;
  };
  gang(gltf, '', 0, false);
  for (const n of [...liste(gltf.extensionsUsed), ...liste(gltf.extensionsRequired)]) if (typeof n === 'string') erweiterungen.add(n);

  const skript = new RegExp(g.skriptNamenMuster, 'i');
  for (const n of erweiterungen) {
    if (g.erweiterungenErlaubt.includes(n)) continue;
    if (istObjekt(g.nichtLesbar) && typeof g.nichtLesbar[n] === 'string') { nein('gepackt', `extensions.${n}`, g.nichtLesbar[n]); continue; }
    if (g.skriptErweiterungen.includes(n) || skript.test(n)) nein('skript', `extensions.${n}`, `Die Erweiterung ${n} kann Abfolgen oder Programme tragen. Eine Figur ist nur Daten.`);
    else nein('erweiterung', `extensions.${n}`, `Die Erweiterung ${n} steht nicht in der Liste der erlaubten.`);
  }
}

const ZAHL_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const ZAHL_BREITE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function vermesse(gltf, bin, g, nein, gross) {
  const sichten = liste(gltf.bufferViews);
  const zugriffe = liste(gltf.accessors);
  const puffer = liste(gltf.buffers);
  if (puffer.length > 1) nein('adresse', 'buffers', 'Die Datei nennt mehr als einen Datenteil. Alles muss im einen Teil der Datei liegen.');
  if (puffer.length === 1 && (!ganz(puffer[0]?.byteLength) || puffer[0].byteLength > bin.length)) {
    nein('kaputt', 'buffers[0]', 'Der Datenteil ist kürzer als angegeben.');
  }
  const sicht = (i, stelle) => {
    const s = sichten[i];
    const ab = s?.byteOffset ?? 0;
    if (!istObjekt(s) || (s.buffer ?? 0) !== 0 || !ganz(ab) || !ganz(s.byteLength) || ab + s.byteLength > bin.length) {
      nein('kaputt', stelle, 'Ein Verweis zeigt neben den Datenteil der Datei.');
      return null;
    }
    return bin.subarray(ab, ab + s.byteLength);
  };
  sichten.forEach((_, i) => sicht(i, `bufferViews[${i}]`));
  // Ein Zahlenfeld darf nur Zahlen nennen, die in der Datei liegen. Sonst macht der Leser aus wenigen Bytes Beschreibung
  // viel Speicher. Das ist Schutz und weist immer ab, gleich was in nurHinweis steht.
  zugriffe.forEach((z, i) => {
    if (!istObjekt(z) || !ganz(z.count) || z.count === 0) return;
    const stelle = `accessors[${i}]`;
    if (z.bufferView === undefined) { nein('kaputt', stelle, 'Ein Zahlenfeld nennt Zahlen, die nicht in der Datei liegen.'); return; }
    const s = sichten[z.bufferView];
    const je = (ZAHL_BYTES[z.componentType] ?? 0) * (ZAHL_BREITE[z.type] ?? 0);
    if (!istObjekt(s) || !ganz(s.byteLength) || !je) return; // den Verweis und die Form nennt schon ein anderer Befund oder der Leser
    const schritt = ganz(s.byteStride) && s.byteStride ? s.byteStride : je;
    if (schritt < je || (ganz(z.byteOffset) ? z.byteOffset : 0) + (z.count - 1) * schritt + je > s.byteLength) nein('kaputt', stelle, 'Ein Zahlenfeld reicht über seinen Bereich in der Datei hinaus.');
  });

  const masse = { dreiecke: 0, knoten: liste(gltf.nodes).length, knochen: 0, netze: liste(gltf.meshes).length, texturen: liste(gltf.images).length, groessteTextur: 0, texel: 0 };
  const anzahl = (i) => (ganz(zugriffe[i]?.count) ? zugriffe[i].count : 0);
  for (const netz of liste(gltf.meshes)) {
    for (const teil of liste(netz?.primitives)) {
      const art = teil?.mode ?? 4;
      const punkte = teil?.indices !== undefined ? anzahl(teil.indices) : anzahl(teil?.attributes?.POSITION);
      // Dreiecksliste: drei Punkte je Dreieck; Streifen und Faecher: ein Dreieck je weiterem Punkt.
      masse.dreiecke += art === 4 ? Math.floor(punkte / 3) : art === 5 || art === 6 ? Math.max(0, punkte - 2) : 0;
    }
  }
  for (const haut of liste(gltf.skins)) masse.knochen = Math.max(masse.knochen, liste(haut?.joints).length);

  let bildZuGross = false; // ein einzelnes Bild ueber bildFest: dann nennt die Summe nicht dasselbe noch einmal
  liste(gltf.images).forEach((bild, i) => {
    const stelle = `images[${i}]`;
    if (!istObjekt(bild) || !ganz(bild.bufferView)) return nein('kaputt', stelle, 'Ein Bild liegt nicht in der Datei.');
    if (!g.bildarten.includes(bild.mimeType)) return nein('dateiart', stelle, `Bilder der Art ${String(bild.mimeType).slice(0, 40)} sind nicht erlaubt. Erlaubt: ${g.bildarten.join(', ')}.`);
    const b = sicht(bild.bufferView, stelle);
    if (!b) return undefined;
    const m = bildmasse(b);
    if (!m || m.art !== bild.mimeType) return nein('dateiart', stelle, 'Der Inhalt eines Bildes passt nicht zu seiner angegebenen Art.');
    if (m.breite < 1 || m.hoehe < 1) return nein('kaputt', stelle, 'Ein Bild hat keine Fläche.');
    masse.groessteTextur = Math.max(masse.groessteTextur, m.breite, m.hoehe);
    masse.texel += m.breite * m.hoehe;
    // Kein Mass der Darstellung, sondern Schutz: ein Bild wird zum Verkleinern erst ganz entpackt, und wenige Bytes
    // koennen Masse nennen, die dabei den Speicher fuellen. Diese Grenze weist immer ab, auch wenn textur nur Hinweis ist.
    const fest = istObjekt(g.bildFest) ? g.bildFest : null;
    if (fest && !(m.breite <= fest.kante_px && m.hoehe <= fest.kante_px && m.breite * m.hoehe <= fest.bildpunkte)) {
      bildZuGross = true;
      return nein('groesse', stelle, `Ein Bild ist ${m.breite} × ${m.hoehe} Bildpunkte groß. Mehr als ${fest.kante_px} je Kante oder ${fest.bildpunkte} Bildpunkte entpackt der Zeichner nicht: das Bild kleiner neu ausgeben.`);
    }
    if (m.breite > g.texturMax_px || m.hoehe > g.texturMax_px) gross('textur', stelle, `Ein Bild ist ${m.breite} × ${m.hoehe} Bildpunkte groß, die Schwelle liegt bei ${g.texturMax_px} je Kante.`);
    return undefined;
  });

  const zu = (wert, max, code, text) => { if (wert > max) gross(code, '', `${text}: ${wert}, die Schwelle liegt bei ${max}.`); };
  zu(masse.dreiecke, g.dreieckeMax, 'dreiecke', 'Dreiecke');
  zu(masse.knoten, g.knotenMax, 'knoten', 'Knoten');
  zu(masse.knochen, g.knochenMax, 'knochen', 'Knochen');
  zu(masse.netze, g.netzeMax, 'netze', 'Netze');
  zu(masse.texturen, g.texturenMax, 'textur', 'Bilder');
  zu(masse.texel, g.texelMax, 'textur', 'Bildpunkte aller Bilder zusammen');
  // Wie je Bild: die Summe, die der Zeichner hoechstens entpackt. Schutz, weist immer ab.
  if (istObjekt(g.bildFest) && ganz(g.bildFest.alleBilder_bildpunkte) && !bildZuGross && masse.texel > g.bildFest.alleBilder_bildpunkte) {
    nein('groesse', 'images', `Die Bilder der Datei haben zusammen ${masse.texel} Bildpunkte. Mehr als ${g.bildFest.alleBilder_bildpunkte} entpackt der Zeichner nicht: Bilder kleiner neu ausgeben.`);
  }
  return masse;
}

function leseRechte(gltf, g) {
  const erw = istObjekt(gltf.extensions) ? gltf.extensions : {};
  const art = istObjekt(erw.VRMC_vrm) ? 'vrm1' : istObjekt(erw.VRM) ? 'vrm0' : null;
  if (!art) return null;
  const wurzel = art === 'vrm1' ? erw.VRMC_vrm : erw.VRM;
  const meta = istObjekt(wurzel.meta) ? wurzel.meta : {};
  const tafel = g.rechte[art];
  const rechte = {};
  for (const [recht, regel] of Object.entries(tafel)) {
    const roh = regel.feld ? meta[regel.feld] : undefined;
    const schluessel = typeof roh === 'string' || typeof roh === 'boolean' ? String(roh) : '';
    rechte[recht] = Object.hasOwn(regel.werte, schluessel) ? regel.werte[schluessel] : regel.sonst;
    if (regel.nieBei && regel.nieBei.werte.includes(meta[regel.nieBei.feld])) rechte[recht] = regel.sonst;
  }
  const text = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
  const urheber = meta[g.rechte.urheber[art]];
  const angaben = {
    name: text(meta[g.rechte.name[art]]),
    urheber: liste(Array.isArray(urheber) ? urheber : [urheber]).map(text).filter(Boolean).slice(0, 8),
    // Adressen werden angezeigt und nie geladen.
    lizenzAdresse: text(meta.licenseUrl),
    weitereAdresse: text(meta.otherLicenseUrl ?? meta.otherPermissionUrl),
  };

  const namen = new Set();
  for (const netz of liste(gltf.meshes)) {
    for (const n of liste(netz?.extras?.targetNames)) namen.add(n);
    for (const teil of liste(netz?.primitives)) for (const n of liste(teil?.extras?.targetNames)) namen.add(n);
  }
  const formen = art === 'vrm1'
    ? Object.keys(istObjekt(wurzel.expressions?.preset) ? wurzel.expressions.preset : {})
    : liste(wurzel.blendShapeMaster?.blendShapeGroups).map((e) => String(e?.presetName ?? '').toLowerCase());
  return { art, fassung: art === 'vrm1' ? '1.0' : '0.x', rechte, angaben, namen, formen };
}

const TEXT = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');

/** Der Wert an einem Pfad der Beschreibung (Liste von Namen), oder undefined. */
function amPfad(gltf, pfad) {
  let v = gltf;
  for (const k of liste(pfad)) v = istObjekt(v) ? v[k] : undefined;
  return v;
}

/**
 * Eine glTF-Datei ohne VRM-Angaben. Rechte stehen nicht in der Datei: sie nennt der Mensch (`mensch.rechte`), und was
 * er nicht nennt, gilt als das Strengere. Was die Datei ueber sich sagt (Titel, Urheber, Lizenz als Text), wird nur
 * angezeigt.
 */
function leseGlb(gltf, g, mensch) {
  const tafel = g.glb;
  const m = istObjekt(mensch) ? mensch : {};
  const genannt = istObjekt(m.rechte) ? m.rechte : {};
  const rechte = {};
  for (const [recht, regel] of Object.entries(tafel.rechte)) rechte[recht] = regel.werte.includes(genannt[recht]) ? genannt[recht] : regel.sonst;
  const erster = (feld) => { for (const pfad of liste(tafel.angaben[feld])) { const t = TEXT(amPfad(gltf, pfad)); if (t) return t; } return ''; };
  const eigen = (feld) => TEXT(m[feld]);
  const urheber = liste(Array.isArray(m.urheber) ? m.urheber : [m.urheber]).map(TEXT).filter(Boolean);
  const angaben = {
    name: eigen('name') || erster('name'),
    urheber: (urheber.length ? urheber : [erster('urheber')].filter(Boolean)).slice(0, 8),
    lizenzAdresse: '',
    weitereAdresse: '',
    // Freie Texte, nur zur Anzeige; nichts davon wird geladen.
    lizenz: eigen('lizenz') || erster('lizenz'),
    quelle: eigen('quelle') || erster('quelle'),
    vermerk: erster('vermerk'),
  };
  const namen = new Set();
  for (const netz of liste(gltf.meshes)) {
    for (const n of liste(netz?.extras?.targetNames)) namen.add(n);
    for (const teil of liste(netz?.primitives)) for (const n of liste(teil?.extras?.targetNames)) namen.add(n);
  }
  return { art: 'glb', fassung: null, rechte, angaben, namen, formen: [], vomMenschen: Object.keys(tafel.rechte).filter((r) => tafel.rechte[r].werte.includes(genannt[r])) };
}

/**
 * Prueft eine Figurdatei. `bytes` ist die ganze Datei als Uint8Array.
 * - `absicht`: Liste aus `teilen`, `abgewandelt_teilen`, `verkauf`, `ab18` (Namen aus den Grenzen): was die
 *   Einreichung mit der Figur vorhat. Erlaubt die Datei es nicht, wird sie mit dem Code `lizenz` abgewiesen.
 *   Ohne Absicht (eigener Gebrauch auf dem eigenen Rechner) weist keine Rechte-Angabe ab.
 * - `gesichtswerte`: die 52 Namen (format/gesichtswerte.json, Feld `namen`), um die Mimik einzuschaetzen.
 * - `mensch`: nur fuer Dateien ohne VRM-Angaben (Art `glb`): was der Mensch beim Ablegen nennt,
 *   `{ rechte: { teilen: 'ja', ... }, name, urheber, lizenz, quelle }`. Eine VRM-Datei traegt ihre Rechte selbst;
 *   dort zaehlt `mensch` nicht.
 *
 * Liefert `{ ok, befunde, hinweise, anpassungen, art, vrm, rechte, rechteVon, folgen, angaben, masse, mimik }`.
 * `art` ist `vrm1`, `vrm0` oder `glb`; `vrm` die Fassung (`1.0`, `0.x`) oder `null`. `anpassungen` nennt Groessen
 * ueber einer Schwelle, die nicht abweisen (Liste `vrm.nurHinweis`): der Zeichner passt die Darstellung an. Wirft nie.
 *
 * Codes: `groesse`, `kaputt`, `dateiart`, `adresse`, `skript`, `erweiterung`, `gepackt`, `lizenz`; und, solange sie
 * nicht in `vrm.nurHinweis` stehen, `textur`, `dreiecke`, `knoten`, `knochen`, `netze`.
 */
export function pruefeVrm(bytes, grenzen, { absicht = [], gesichtswerte = [], mensch = null } = {}) {
  const g = grenzen.vrm;
  const befunde = [];
  const hinweise = [];
  const nein = (code, stelle, text) => {
    befunde.push({ code, stelle, text });
    return null;
  };
  const anpassungen = [];
  // Groessen ueber einer Schwelle: was in nurHinweis steht, weist nicht ab; der Zeichner richtet sich danach.
  const gross = (code, stelle, text) => {
    if (!liste(g.nurHinweis).includes(code)) return nein(code, stelle, `${text} Mehr nimmt der Prüfer nicht an.`);
    anpassungen.push({ code, stelle, text: `${text} ${g.anpassung?.[code] ?? ''}`.trim() });
    return null;
  };
  const antwort = (mehr = {}) => ({ ok: befunde.length === 0, befunde, hinweise, anpassungen, ...mehr });
  try {
    if (!(bytes instanceof Uint8Array)) {
      nein('kaputt', '', 'Erwartet wird die Datei als Bytes.');
      return antwort();
    }
    if (bytes.length > g.dateiMax_bytes) {
      nein('groesse', '', `Die Datei hat ${bytes.length} Bytes. Erlaubt sind höchstens ${g.dateiMax_bytes}.`);
      return antwort();
    }
    const teile = zerlege(bytes, g, nein);
    if (!teile) return antwort();
    const { gltf, bin } = teile;

    durchsuche(gltf, grenzen, nein);
    const masse = { bytes: bytes.length, ...vermesse(gltf, bin, g, nein, gross) };
    const r = leseRechte(gltf, g) ?? leseGlb(gltf, g, mensch);
    const glb = r.art === 'glb';

    for (const a of liste(absicht)) {
      const regeln = g.absicht[a];
      if (!Array.isArray(regeln)) {
        nein('lizenz', a, 'Diese Absicht kennt der Prüfer nicht.');
        continue;
      }
      for (const regel of regeln) {
        if (!regel.braucht.includes(r.rechte[regel.recht])) {
          nein('lizenz', regel.recht, `Die Einreichung widerspricht den Rechten in der Datei (${a}): ${g.folgen[regel.recht]?.[r.rechte[regel.recht]] ?? regel.recht}`);
        }
      }
    }
    if (liste(absicht).length && r.rechte.nennung === 'ja' && !r.angaben.urheber.length) {
      nein('lizenz', 'urheber', 'Die Datei verlangt die Nennung des Urhebers, nennt aber keinen.');
    }
    const folgen = Object.entries(r.rechte).map(([recht, wert]) => g.folgen[recht]?.[wert]).filter(Boolean);

    let mimik;
    if (glb) {
      // Ohne VRM-Angaben zaehlen die Namen der Formen selbst; Gross- und Kleinschreibung zaehlt nicht.
      const klein = new Set([...r.namen].map((n) => String(n).toLowerCase()));
      const da = gesichtswerte.filter((n) => klein.has(n.toLowerCase())).length;
      const mund = liste(g.glb.mundformen).some((n) => klein.has(n));
      mimik = gesichtswerte.length && da === gesichtswerte.length ? 'voll' : da || mund ? 'grob' : 'keine';
      if (mimik === 'grob') hinweise.push('Die Figur trägt nur einen Teil der Gesichtswerte. Die Mimik wird gröber.');
      if (mimik === 'keine') hinweise.push('Die Figur hat keine Formen mit den Namen der Gesichtswerte. Sie wird gezeichnet, ihr Mund kann nicht mitsprechen.');
      if (!liste(gltf.skins).length) hinweise.push('Die Figur hat kein Skelett. Sie wird gezeichnet und steht still.');
      if (!r.vomMenschen.length) hinweise.push('Die Datei nennt keine Rechte. Quelle und Lizenz nennt der Mensch beim Ablegen; ohne Angabe gelten die strengsten Vorgaben.');
    } else {
      const fehlen = gesichtswerte.filter((n) => !r.namen.has(n)).length;
      const mund = g.mundformen[r.art].every((n) => r.formen.includes(n));
      mimik = gesichtswerte.length && fehlen === 0 ? 'voll' : mund ? 'grob' : 'keine';
      if (mimik === 'grob') hinweise.push('Der Figur fehlen feine Gesichtswerte. Der Mund folgt den fünf Mundformen der Datei; die Mimik wird gröber.');
      if (mimik === 'keine') hinweise.push('Die Figur hat weder die feinen Gesichtswerte noch die fünf Mundformen. Ihr Mund kann nicht mitsprechen.');
      if (!r.angaben.lizenzAdresse && r.art === 'vrm1') hinweise.push('Die Datei nennt keine Lizenz. Es gelten die strengsten Vorgaben.');
    }
    for (const a of anpassungen) hinweise.push(a.text);

    return antwort({ art: r.art, vrm: r.fassung, rechte: r.rechte, rechteVon: glb ? 'mensch' : 'datei', folgen, angaben: r.angaben, masse, mimik });
  } catch {
    // Kein Sonderfall soll den Aufrufer treffen: was sich nicht lesen laesst, ist kaputt.
    nein('kaputt', '', 'Die Datei lässt sich nicht lesen.');
    return antwort();
  }
}
