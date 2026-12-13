// Liest eine Figurdatei (VRM 1.0, VRM 0.x oder glTF binaer ohne VRM-Angaben) in ein Modell fuer den Zeichner: Knoten, Netze, Haeute, Stoffe,
// Bilder, Knochen und Ausdruecke. Reines Lesen: nichts wird ausgefuehrt, nichts geladen, keiner Adresse gefolgt.
//
// Gedacht fuer Dateien, die der Pruefer (pruefer/vrm.mjs) angenommen hat; `laden.mjs` haelt diese Reihenfolge ein.
// Trotzdem prueft dieser Leser jeden Verweis selbst und wirft nie: was nicht passt, wird ein `fehler` mit einem Satz.

import { ausTeilen, einheit, mal, punkt } from './mathe.mjs';

const TEIL_JSON = 0x4e4f534a;
const TEIL_BIN = 0x004e4942;
const ZAHLART = {
  5120: [1, (d, o) => d.getInt8(o), 127],
  5121: [1, (d, o) => d.getUint8(o), 255],
  5122: [2, (d, o) => d.getInt16(o, true), 32767],
  5123: [2, (d, o) => d.getUint16(o, true), 65535],
  5125: [4, (d, o) => d.getUint32(o, true), 0],
  5126: [4, (d, o) => d.getFloat32(o, true), 0],
};
const BREITE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const liste = (v) => (Array.isArray(v) ? v : []);
const ganz = (v) => Number.isInteger(v) && v >= 0;
const zahlen = (v, n, sonst) => (Array.isArray(v) && v.length === n && v.every(Number.isFinite) ? v : sonst);

class Lesefehler extends Error {}
const nein = (text) => { throw new Lesefehler(text); };

function teile(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let json = null;
  let bin = new Uint8Array(0);
  let ort = 12;
  while (ort + 8 <= bytes.length) {
    const laenge = d.getUint32(ort, true);
    const art = d.getUint32(ort + 4, true);
    if (ort + 8 + laenge > bytes.length) nein('Ein Teil der Datei reicht über ihr Ende hinaus.');
    const stueck = bytes.subarray(ort + 8, ort + 8 + laenge);
    if (art === TEIL_JSON && !json) json = stueck;
    else if (art === TEIL_BIN) bin = stueck;
    ort += 8 + laenge;
  }
  if (!json) nein('Die Datei hat keine Beschreibung.');
  const gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  if (!istObjekt(gltf)) nein('Die Beschreibung in der Datei ist kein Objekt.');
  return { gltf, bin };
}

/** Ein Knotenname, wie ihn die Namenstafel vergleicht: klein, nur Buchstaben und Ziffern, ohne Vorsilbe. */
export function knochenName(name, tafel) {
  let n = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  for (let weiter = true; weiter;) {
    weiter = false;
    for (const v of liste(tafel?.vorsilben)) if (v && n.length > v.length && n.startsWith(v)) { n = n.slice(v.length); weiter = true; }
  }
  return n;
}

/**
 * Liest die Datei. `grenzen` ist der Abschnitt `vrm` aus daten/zeichner-grenzen.json (fuer diesen Rechner: siehe
 * `grenzenFuerRechner` in laden.mjs). `knochenNamen` ist daten/knochen-namen.json; ohne sie findet der Leser in einer
 * Datei ohne VRM-Angaben keine Knochen, und die Figur steht still.
 * Liefert `{ modell }` oder `{ fehler }`. `modell.hinweise` nennt, was fuer diesen Rechner weggelassen wurde.
 */
export function leseVrm(bytes, grenzen, { knochenNamen = null } = {}) {
  try {
    return { modell: lese(bytes, grenzen, knochenNamen) };
  } catch (e) {
    return { fehler: e instanceof Lesefehler ? e.message : 'Die Figurdatei lässt sich nicht lesen.' };
  }
}

function lese(bytes, grenzen, knochenNamen) {
  const ausgelassen = { teile: 0, punkte: 0, formen: 0 };
  if (!(bytes instanceof Uint8Array) || bytes.length < 20) nein('Die Datei ist zu kurz für eine Figurdatei.');
  const { gltf, bin } = teile(bytes);
  const sichten = liste(gltf.bufferViews);
  const zugriffe = liste(gltf.accessors);
  const daten = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);

  const sicht = (i) => {
    const s = sichten[i];
    const ab = s?.byteOffset ?? 0;
    if (!istObjekt(s) || (s.buffer ?? 0) !== 0 || !ganz(ab) || !ganz(s.byteLength) || ab + s.byteLength > bin.length) nein('Ein Verweis zeigt neben den Datenteil der Datei.');
    return { ab, laenge: s.byteLength, schritt: ganz(s.byteStride) ? s.byteStride : 0 };
  };

  // Ein Zugriff als Zahlenfeld: Kommazahlen (normiert, wo die Datei es sagt) oder ganze Zahlen.
  const zugriff = (i, art, ganzzahlig = false) => {
    const z = zugriffe[i];
    const breite = BREITE[z?.type];
    const zahl = ZAHLART[z?.componentType];
    if (!istObjekt(z) || !breite || !zahl || !ganz(z.count) || z.type !== art) nein('Ein Zahlenfeld der Datei hat nicht die erwartete Form.');
    if (z.count > grenzen.punkteMax * 16) nein('Ein Zahlenfeld der Datei ist zu groß.');
    const aus = ganzzahlig ? new Uint32Array(z.count * breite) : new Float32Array(z.count * breite);
    // Ohne Datenstelle steht das Feld auf null (glTF); duenn besetzte Felder liest dieser Zeichner nicht.
    if (z.sparse !== undefined) nein('Die Datei nutzt dünn besetzte Zahlenfelder. Die liest dieser Zeichner nicht.');
    if (z.bufferView === undefined) return aus;
    const s = sicht(z.bufferView);
    const [bytesJe, lies, max] = zahl;
    const schritt = s.schritt || bytesJe * breite;
    const ab = s.ab + (ganz(z.byteOffset) ? z.byteOffset : 0);
    if (z.count && ab + (z.count - 1) * schritt + bytesJe * breite > s.ab + s.laenge) nein('Ein Zahlenfeld reicht über seinen Bereich hinaus.');
    const normiert = z.normalized === true && max > 0 && !ganzzahlig;
    for (let k = 0; k < z.count; k++) {
      for (let j = 0; j < breite; j++) {
        const x = lies(daten, ab + k * schritt + j * bytesJe);
        aus[k * breite + j] = normiert ? Math.max(x / max, -1) : x;
      }
    }
    return aus;
  };

  // ── Knoten ───────────────────────────────────────────────────────────────────────────────────────────────────
  const knoten = liste(gltf.nodes).map((n) => {
    const k = istObjekt(n) ? n : {};
    const t = zahlen(k.translation, 3, [0, 0, 0]);
    const r = zahlen(k.rotation, 4, [0, 0, 0, 1]);
    const s = zahlen(k.scale, 3, [1, 1, 1]);
    const fest = zahlen(k.matrix, 16, null);
    return { name: typeof k.name === 'string' ? k.name.slice(0, 64) : '', eltern: -1, kinder: [], t, r, s, fest: fest ? new Float32Array(fest) : null, netz: ganz(k.mesh) ? k.mesh : -1, haut: ganz(k.skin) ? k.skin : -1 };
  });
  if (knoten.length > grenzen.knotenMax) nein('Die Figur hat zu viele Knoten.');
  liste(gltf.nodes).forEach((n, i) => {
    for (const kind of liste(n?.children)) {
      if (!ganz(kind) || kind >= knoten.length || kind === i || knoten[kind].eltern !== -1) nein('Die Knoten der Figur bilden keinen Baum.');
      knoten[kind].eltern = i;
      knoten[i].kinder.push(kind);
    }
  });
  // Reihenfolge von oben nach unten; ein Kreis faellt auf, weil dann Knoten fehlen.
  const folge = [];
  const stapel = knoten.map((k, i) => (k.eltern === -1 ? i : -1)).filter((i) => i >= 0).reverse();
  while (stapel.length) {
    const i = stapel.pop();
    folge.push(i);
    for (let j = knoten[i].kinder.length - 1; j >= 0; j--) stapel.push(knoten[i].kinder[j]);
  }
  if (folge.length !== knoten.length) nein('Die Knoten der Figur bilden keinen Baum.');

  // ── Stoffe und Bilder ────────────────────────────────────────────────────────────────────────────────────────
  const bilder = liste(gltf.images).map((b) => {
    const s = sicht(b?.bufferView);
    return { art: String(b?.mimeType ?? ''), bytes: bin.subarray(s.ab, s.ab + s.laenge) };
  });
  const bildVon = (verweis) => {
    const t = liste(gltf.textures)[verweis?.index];
    return ganz(t?.source) && t.source < bilder.length && (verweis.texCoord ?? 0) === 0 ? t.source : -1;
  };
  const stoffe = liste(gltf.materials).map((m) => {
    // Aeltere Stoffe nennen Farbe und Bild in einer Erweiterung; gelesen wird davon nur die Grundfarbe.
    const alt = m?.extensions?.KHR_materials_pbrSpecularGlossiness;
    const p = istObjekt(m?.pbrMetallicRoughness) ? m.pbrMetallicRoughness : istObjekt(alt) ? { baseColorFactor: alt.diffuseFactor, baseColorTexture: alt.diffuseTexture } : {};
    const art = ['OPAQUE', 'MASK', 'BLEND'].includes(m?.alphaMode) ? m.alphaMode : 'OPAQUE';
    return {
      farbe: zahlen(p.baseColorFactor, 4, [1, 1, 1, 1]).map((x) => Math.min(Math.max(x, 0), 1)),
      bild: bildVon(p.baseColorTexture),
      art,
      schwelle: Number.isFinite(m?.alphaCutoff) ? m.alphaCutoff : 0.5,
      beidseitig: m?.doubleSided === true,
    };
  });

  // ── Netze ────────────────────────────────────────────────────────────────────────────────────────────────────
  let punkteGesamt = 0;
  let formpunkteGesamt = 0; // bewegte Punkte aller Formen aller Netzteile zusammen
  const netze = liste(gltf.meshes).map((netz) => {
    const namen = liste(netz?.extras?.targetNames);
    const stuecke = [];
    let formenZahl = 0;
    for (const teil of liste(netz?.primitives)) {
      if ((teil?.mode ?? 4) !== 4) continue; // nur Dreieckslisten werden gezeichnet
      const a = istObjekt(teil.attributes) ? teil.attributes : {};
      if (!ganz(a.POSITION)) continue;
      // Was nicht mehr in das Budget dieses Rechners passt, wird weggelassen, nicht abgewiesen.
      const zahl = ganz(zugriffe[a.POSITION]?.count) ? zugriffe[a.POSITION].count : 0;
      if (!(punkteGesamt + zahl <= grenzen.punkteMax)) { ausgelassen.teile += 1; ausgelassen.punkte += zahl; continue; }
      const punkte = zugriff(a.POSITION, 'VEC3');
      const n = punkte.length / 3;
      punkteGesamt += n;
      const verweise = ganz(teil.indices) ? zugriff(teil.indices, 'SCALAR', true) : Uint32Array.from({ length: n }, (_, i) => i);
      for (const v of verweise) if (v >= n) nein('Ein Dreieck der Figur zeigt auf einen Punkt, den es nicht gibt.');
      const gelenke = ganz(a.JOINTS_0) && ganz(a.WEIGHTS_0) ? Uint16Array.from(zugriff(a.JOINTS_0, 'VEC4', true)) : null;
      const gewichte = gelenke ? zugriff(a.WEIGHTS_0, 'VEC4') : null;
      const normalen = ganz(a.NORMAL) ? zugriff(a.NORMAL, 'VEC3') : null;
      const uv = ganz(a.TEXCOORD_0) ? zugriff(a.TEXCOORD_0, 'VEC2') : null;
      for (const feld of [normalen, gelenke, gewichte].filter(Boolean)) if (feld.length / (feld === normalen ? 3 : 4) !== n) nein('Die Felder eines Netzes sind verschieden lang.');
      if (uv && uv.length / 2 !== n) nein('Die Felder eines Netzes sind verschieden lang.');
      // Formen: nur die Punkte, die sich bewegen (die meisten Formen fassen wenige Punkte an).
      const formen = liste(teil.targets).slice(0, grenzen.formenMax).map((ziel) => {
        if (!ganz(ziel?.POSITION)) return { stellen: new Uint32Array(0), delta: new Float32Array(0) };
        const d = zugriff(ziel.POSITION, 'VEC3');
        if (d.length !== punkte.length) nein('Eine Form passt nicht zu ihrem Netz.');
        const stellen = [];
        for (let i = 0; i < n; i++) if (d[i * 3] !== 0 || d[i * 3 + 1] !== 0 || d[i * 3 + 2] !== 0) stellen.push(i);
        // Je Netz sind Punkte und Formen begrenzt, ihr Produkt ueber alle Netzteile nicht: hier die Summe.
        // Ueber dem Budget dieses Rechners bleibt die Form leer: die Figur wird gezeichnet, dieser Zug fehlt.
        if (!(formpunkteGesamt + stellen.length <= grenzen.formpunkteMax)) { ausgelassen.formen += 1; return { stellen: new Uint32Array(0), delta: new Float32Array(0) }; }
        formpunkteGesamt += stellen.length;
        const delta = new Float32Array(stellen.length * 3);
        stellen.forEach((p, k) => delta.set(d.subarray(p * 3, p * 3 + 3), k * 3));
        return { stellen: Uint32Array.from(stellen), delta };
      });
      formenZahl = Math.max(formenZahl, formen.length);
      const teilNamen = liste(teil?.extras?.targetNames);
      stuecke.push({ punkte, normalen, uv, gelenke, gewichte, verweise, stoff: ganz(teil.material) && teil.material < stoffe.length ? teil.material : -1, formen, namen: teilNamen.length ? teilNamen : namen });
    }
    const formNamen = [];
    for (let i = 0; i < formenZahl; i++) {
      const n = stuecke.map((s) => s.namen[i]).find((x) => typeof x === 'string');
      formNamen.push(typeof n === 'string' ? n.slice(0, 64) : '');
    }
    return { teile: stuecke, formen: formenZahl, formNamen };
  });

  const haeute = liste(gltf.skins).map((h) => {
    const gelenke = liste(h?.joints);
    if (!gelenke.length || gelenke.length > grenzen.knochenMax || gelenke.some((g) => !ganz(g) || g >= knoten.length)) nein('Eine Haut der Figur nennt Knochen, die es nicht gibt.');
    const invers = ganz(h.inverseBindMatrices) ? zugriff(h.inverseBindMatrices, 'MAT4') : null;
    if (invers && invers.length !== gelenke.length * 16) nein('Eine Haut der Figur passt nicht zu ihren Knochen.');
    const feld = invers ?? new Float32Array(gelenke.length * 16);
    if (!invers) gelenke.forEach((_, i) => feld.set(einheit(), i * 16));
    return { gelenke, invers: feld };
  });
  for (const k of knoten) {
    if (k.netz >= netze.length) k.netz = -1;
    if (k.haut >= haeute.length) k.haut = -1;
    if (k.netz >= 0 && k.haut >= 0) {
      const anzahl = haeute[k.haut].gelenke.length;
      for (const t of netze[k.netz].teile) if (t.gelenke) for (const g of t.gelenke) if (g >= anzahl) nein('Ein Punkt der Figur hängt an einem Knochen, den es nicht gibt.');
    }
  }

  // ── VRM: Knochen und Ausdruecke ──────────────────────────────────────────────────────────────────────────────
  const erw = istObjekt(gltf.extensions) ? gltf.extensions : {};
  const art = istObjekt(erw.VRMC_vrm) ? 'vrm1' : istObjekt(erw.VRM) ? 'vrm0' : 'glb';
  const wurzel = art === 'vrm1' ? erw.VRMC_vrm : art === 'vrm0' ? erw.VRM : {};
  const knochen = {};
  const merke = (name, nr) => { if (typeof name === 'string' && ganz(nr) && nr < knoten.length) knochen[name] = nr; };
  if (art === 'glb') {
    // Ohne VRM-Angaben: Knochen am Namen des Knotens (Namenstafel). Ein Knoten einer Haut geht vor.
    const inHaut = new Set(haeute.flatMap((h) => h.gelenke));
    const vereinfacht = knoten.map((k) => knochenName(k.name, knochenNamen));
    for (const [name, namen] of Object.entries(istObjekt(knochenNamen?.knochen) ? knochenNamen.knochen : {})) {
      const gesucht = new Set(liste(namen).map((n) => knochenName(n, null)));
      const treffer = folge.filter((i) => vereinfacht[i] && gesucht.has(vereinfacht[i]));
      const nr = treffer.find((i) => inHaut.has(i)) ?? treffer[0];
      if (nr !== undefined) merke(name, nr);
    }
  } else if (art === 'vrm1') for (const [name, e] of Object.entries(istObjekt(wurzel.humanoid?.humanBones) ? wurzel.humanoid.humanBones : {})) merke(name, e?.node);
  else for (const e of liste(wurzel.humanoid?.humanBones)) merke(e?.bone, e?.node);

  const ausdruecke = [];
  const binde = (name, vorgabe, binden) => {
    if (typeof name !== 'string' || !name || ausdruecke.length >= grenzen.ausdrueckeMax) return;
    ausdruecke.push({ name: name.slice(0, 64), vorgabe, binden: binden.filter((b) => b.netz >= 0 && b.netz < netze.length && ganz(b.form) && b.form < netze[b.netz].formen && Number.isFinite(b.gewicht)) });
  };
  if (art === 'glb') {
    // Keine Ausdruecke in der Datei: die Formen gehen ueber ihre Namen (ausdruck.mjs).
  } else if (art === 'vrm1') {
    for (const [gruppe, vorgabe] of [['preset', true], ['custom', false]]) {
      for (const [name, e] of Object.entries(istObjekt(wurzel.expressions?.[gruppe]) ? wurzel.expressions[gruppe] : {})) {
        binde(name, vorgabe, liste(e?.morphTargetBinds).map((b) => ({ netz: knoten[b?.node]?.netz ?? -1, form: b?.index, gewicht: b?.weight })));
      }
    }
  } else {
    for (const e of liste(wurzel.blendShapeMaster?.blendShapeGroups)) {
      const vor = typeof e?.presetName === 'string' ? e.presetName.toLowerCase() : '';
      const vorgabe = vor !== '' && vor !== 'unknown';
      // VRM 0.x zaehlt Gewichte von 0 bis 100.
      binde(vorgabe ? vor : e?.name, vorgabe, liste(e?.binds).map((b) => ({ netz: ganz(b?.mesh) ? b.mesh : -1, form: b?.index, gewicht: b?.weight / 100 })));
    }
  }

  // ── Ruhelage und Kasten ──────────────────────────────────────────────────────────────────────────────────────
  const welt = knoten.map(() => einheit());
  for (const i of folge) {
    const k = knoten[i];
    const eigen = k.fest ?? ausTeilen(k.t, k.r, k.s);
    if (k.eltern >= 0) mal(welt[k.eltern], eigen, welt[i]);
    else welt[i].set(eigen);
  }
  const kasten = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const erweitere = (p) => { for (let j = 0; j < 3; j++) { kasten.min[j] = Math.min(kasten.min[j], p[j]); kasten.max[j] = Math.max(kasten.max[j], p[j]); } };
  knoten.forEach((k, i) => {
    if (k.netz < 0) return;
    for (const t of netze[k.netz].teile) {
      // Punkte einer Haut stehen schon im Raum der Figur; die uebrigen haengen an ihrem Knoten.
      const m = t.gelenke && k.haut >= 0 ? null : welt[i];
      const schritt = Math.max(1, Math.floor(t.punkte.length / 3 / 4096));
      for (let p = 0; p < t.punkte.length / 3; p += schritt) {
        const ort = [t.punkte[p * 3], t.punkte[p * 3 + 1], t.punkte[p * 3 + 2]];
        erweitere(m ? punkt(m, ort) : ort);
      }
    }
  });
  if (!Number.isFinite(kasten.min[0])) nein(ausgelassen.teile ? 'Die Figur ist für diesen Rechner zu groß: kein Teil passt in den Speicher, den der Zeichner hier nimmt.' : 'Die Figur hat kein Netz, das sich zeichnen lässt.');
  if (!(kasten.max[1] - kasten.min[1] > 1e-6)) nein('Die Figur hat keine Höhe.');

  const hinweise = [];
  if (ausgelassen.teile) hinweise.push(`Für diesen Rechner hat der Zeichner ${ausgelassen.teile} Teile der Figur weggelassen (${ausgelassen.punkte} Punkte).`);
  if (ausgelassen.formen) hinweise.push(`Für diesen Rechner hat der Zeichner ${ausgelassen.formen} Formen der Figur weggelassen.`);
  return { art, knoten, folge, netze, haeute, stoffe, bilder, knochen, ausdruecke, kasten, ruhe: welt, hinweise, ausgelassen };
}
