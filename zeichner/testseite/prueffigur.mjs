// Baut eine kleine Prueffigur im Format VRM im Speicher: Rumpf, Arme, Kopf mit Augen und Mund, sechs Knochen, ein
// Bild, Mundformen und Lidschlag. Sie entsteht aus diesen Zeilen, damit im Repo keine Figurdatei liegen muss; Test
// und Testseite pruefen und zeichnen damit denselben Weg wie mit einer Datei aus einem Zeichenprogramm.
//
// Laeuft im Browser und in Node (kein Paket, kein Packer: das Bild ist ungepackt gespeichert).

const auf4 = (n) => (n + 3) & ~3;

// ── Ein kleines PNG, ungepackt ──────────────────────────────────────────────────────────────────────────────────
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** PNG aus Farbfeldern nebeneinander: `farben` ist eine Liste aus [r, g, b], jedes Feld `kante` Bildpunkte gross. */
export function farbtafel(farben, kante = 8) {
  const breite = farben.length * kante;
  const zeile = 1 + breite * 4;
  const roh = new Uint8Array(zeile * kante);
  for (let y = 0; y < kante; y++) {
    for (let x = 0; x < breite; x++) roh.set([...farben[Math.floor(x / kante)], 255], y * zeile + 1 + x * 4);
  }
  let a = 1;
  let b = 0;
  for (const x of roh) { a = (a + x) % 65521; b = (b + a) % 65521; }
  const gepackt = new Uint8Array(2 + 5 + roh.length + 4);
  const g = new DataView(gepackt.buffer);
  gepackt.set([0x78, 0x01, 0x01]);
  g.setUint16(3, roh.length, true);
  g.setUint16(5, ~roh.length & 0xffff, true);
  gepackt.set(roh, 7);
  g.setUint32(7 + roh.length, ((b << 16) | a) >>> 0);
  const kopf = new Uint8Array(13);
  const k = new DataView(kopf.buffer);
  k.setUint32(0, breite);
  k.setUint32(4, kante);
  kopf.set([8, 6, 0, 0, 0], 8);
  const stuecke = [['IHDR', kopf], ['IDAT', gepackt], ['IEND', new Uint8Array(0)]];
  const aus = new Uint8Array(8 + stuecke.reduce((s, [, d]) => s + 12 + d.length, 0));
  const d = new DataView(aus.buffer);
  aus.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let ort = 8;
  for (const [name, inhalt] of stuecke) {
    d.setUint32(ort, inhalt.length);
    const mitte = new Uint8Array(4 + inhalt.length);
    mitte.set([...name].map((c) => c.charCodeAt(0)));
    mitte.set(inhalt, 4);
    aus.set(mitte, ort + 4);
    d.setUint32(ort + 8 + inhalt.length, crc(mitte));
    ort += 12 + inhalt.length;
  }
  return aus;
}

// ── Die Figur ───────────────────────────────────────────────────────────────────────────────────────────────────
const FARBEN = [[238, 200, 170], [70, 110, 190], [60, 30, 30], [250, 250, 250]];
const HAUT = 0, STOFF = 1, DUNKEL = 2, HELL = 3;
const KNOCHEN = ['hips', 'spine', 'neck', 'head', 'leftUpperArm', 'rightUpperArm'];
// Wo die Knochen stehen (Meter, Figur blickt nach +z, ihre linke Seite ist +x).
const ORT = [[0, 0.9, 0], [0, 1.1, 0], [0, 1.45, 0], [0, 1.52, 0], [0.19, 1.4, 0], [-0.19, 1.4, 0]];
const ELTERN = [-1, 0, 1, 2, 1, 1];
const FORMEN = ['aa', 'ih', 'ou', 'ee', 'oh', 'blinkLeft', 'blinkRight'];

function geometrie() {
  const orte = [], normalen = [], uv = [], gelenke = [], verweise = [];
  const formen = FORMEN.map(() => new Map()); // Punkt -> [dx, dy, dz]
  const punkt = (p, n, farbe, gelenk) => {
    orte.push(...p);
    normalen.push(...n);
    uv.push((farbe + 0.5) / FARBEN.length, 0.5);
    gelenke.push(gelenk, 0, 0, 0);
    return orte.length / 3 - 1;
  };
  const viereck = (ecken, n, farbe, gelenk) => {
    const [a, b, c, d] = ecken.map((e) => punkt(e, n, farbe, gelenk));
    verweise.push(a, b, c, a, c, d);
    return [a, b, c, d];
  };
  const kasten = (min, max, farbe, gelenk) => {
    const m = [0, 1, 2].map((j) => (min[j] + max[j]) / 2);
    const h = [0, 1, 2].map((j) => (max[j] - min[j]) / 2);
    // Je Seite: Achse der Normalen und die zwei Achsen der Flaeche, so dass u × v nach aussen zeigt.
    for (const [a, s, u, v] of [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]]) {
      const n = [0, 0, 0];
      n[a] = s;
      const ecke = (su, sv) => {
        const p = [...m];
        p[a] += s * h[a];
        p[u] += su * h[u];
        p[v] += sv * h[v];
        return p;
      };
      viereck([ecke(-1, -1), ecke(1, -1), ecke(1, 1), ecke(-1, 1)], n, farbe, gelenk);
    }
  };
  const kugel = (mitte, r, farbe, gelenk, ringe = 10, spalten = 16) => {
    const nr = [];
    for (let i = 0; i <= ringe; i++) {
      nr.push([]);
      for (let j = 0; j <= spalten; j++) {
        const t = (i / ringe) * Math.PI;
        const f = (j / spalten) * 2 * Math.PI;
        const n = [Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)];
        nr[i].push(punkt([mitte[0] + r * n[0], mitte[1] + r * n[1], mitte[2] + r * n[2]], n, farbe, gelenk));
      }
    }
    for (let i = 0; i < ringe; i++) {
      for (let j = 0; j < spalten; j++) verweise.push(nr[i][j], nr[i][j + 1], nr[i + 1][j + 1], nr[i][j], nr[i + 1][j + 1], nr[i + 1][j]);
    }
  };
  // Flaeche auf der Vorderseite des Kopfes: Ecken unten links, unten rechts, oben rechts, oben links.
  const vorn = (x, y, halbB, halbH, z, farbe) => viereck([[x - halbB, y - halbH, z], [x + halbB, y - halbH, z], [x + halbB, y + halbH, z], [x - halbB, y + halbH, z]], [0, 0, 1], farbe, 3);

  kasten([-0.1, 0, -0.07], [0.1, 0.9, 0.07], STOFF, 0); // Beine als ein Block
  kasten([-0.15, 0.9, -0.08], [0.15, 1.45, 0.08], STOFF, 1); // Rumpf
  kasten([-0.035, 1.43, -0.035], [0.035, 1.53, 0.035], HAUT, 2); // Hals
  kasten([0.15, 1.36, -0.04], [0.72, 1.44, 0.04], HAUT, 4); // linker Arm (+x)
  kasten([-0.72, 1.36, -0.04], [-0.15, 1.44, 0.04], HAUT, 5); // rechter Arm
  const kopf = [0, 1.63, 0];
  kugel(kopf, 0.12, HAUT, 3);
  const z = kopf[2] + 0.121;
  const mund = vorn(0, kopf[1] - 0.05, 0.034, 0.006, z, DUNKEL);
  const augen = [vorn(0.045, kopf[1] + 0.02, 0.018, 0.014, z, DUNKEL), vorn(-0.045, kopf[1] + 0.02, 0.018, 0.014, z, DUNKEL)];
  // Glanzpunkt, damit man die Blickrichtung des Kopfes sieht.
  vorn(0.05, kopf[1] + 0.026, 0.004, 0.004, z + 0.001, HELL);
  vorn(-0.04, kopf[1] + 0.026, 0.004, 0.004, z + 0.001, HELL);

  const [ul, ur, or, ol] = mund;
  const setze = (form, p, d) => formen[FORMEN.indexOf(form)].set(p, d);
  for (const p of [ul, ur]) setze('aa', p, [0, -0.032, 0]);
  setze('ih', ul, [-0.008, -0.01, 0]);
  setze('ih', ur, [0.008, -0.01, 0]);
  setze('ih', ol, [-0.008, 0, 0]);
  setze('ih', or, [0.008, 0, 0]);
  for (const [p, s] of [[ul, 1], [ol, 1], [ur, -1], [or, -1]]) setze('ou', p, [0.018 * s, p === ul || p === ur ? -0.008 : 0, 0]);
  for (const [p, s] of [[ul, -1], [ol, -1], [ur, 1], [or, 1]]) setze('ee', p, [0.014 * s, 0, 0]);
  for (const [p, s] of [[ul, 1], [ur, -1]]) setze('oh', p, [0.012 * s, -0.024, 0]);
  for (const [p, s] of [[ol, 1], [or, -1]]) setze('oh', p, [0.012 * s, 0, 0]);
  augen.forEach((auge, i) => {
    for (const p of [auge[2], auge[3]]) setze(i === 0 ? 'blinkLeft' : 'blinkRight', p, [0, -0.026, 0]);
  });
  return { orte, normalen, uv, gelenke, verweise, formen };
}

/**
 * Die Prueffigur als Bytes.
 * - `fassung`: `'1'` (VRM 1.0, blickt nach +z) oder `'0'` (VRM 0.x, blickt nach −z).
 * - `namen`: wenn gesetzt, traegt das Netz zusaetzlich eine (leere) Form je Name; so entsteht eine Figur mit feinen
 *   Gesichtswerten.
 * - `aendern(gltf)`: darf die Beschreibung veraendern, bevor die Datei entsteht.
 */
export function prueffigur({ fassung = '1', namen = [], aendern = () => {} } = {}) {
  const g = geometrie();
  const dreh = fassung === '0' ? -1 : 1; // VRM 0.x: dieselbe Figur, um die Hochachse gedreht
  const wende = (feld) => { for (let i = 0; i < feld.length; i += 3) { feld[i] *= dreh; feld[i + 2] *= dreh; } return feld; };
  const n = g.orte.length / 3;
  const formNamen = [...FORMEN, ...namen];
  const felder = [];
  const lege = (daten, mehr) => { felder.push(daten); return { nr: felder.length - 1, ...mehr }; };
  const orte = wende(Float32Array.from(g.orte));
  const min = [0, 1, 2].map((j) => Math.min(...Array.from({ length: n }, (_, i) => orte[i * 3 + j])));
  const max = [0, 1, 2].map((j) => Math.max(...Array.from({ length: n }, (_, i) => orte[i * 3 + j])));
  const zugriffe = [
    lege(orte, { componentType: 5126, count: n, type: 'VEC3', min, max }),
    lege(wende(Float32Array.from(g.normalen)), { componentType: 5126, count: n, type: 'VEC3' }),
    lege(Float32Array.from(g.uv), { componentType: 5126, count: n, type: 'VEC2' }),
    lege(Uint16Array.from(g.gelenke), { componentType: 5123, count: n, type: 'VEC4' }),
    lege(Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), { componentType: 5126, count: n, type: 'VEC4' }),
    lege(Uint16Array.from(g.verweise), { componentType: 5123, count: g.verweise.length, type: 'SCALAR' }),
  ];
  const ziele = formNamen.map((_, f) => {
    const d = new Float32Array(n * 3);
    for (const [p, delta] of g.formen[f] ?? []) d.set(delta, p * 3);
    zugriffe.push(lege(wende(d), { componentType: 5126, count: n, type: 'VEC3' }));
    return { POSITION: zugriffe.length - 1 };
  });
  const knochenOrt = ORT.map((p) => [p[0] * dreh, p[1], p[2] * dreh]);
  const invers = new Float32Array(KNOCHEN.length * 16);
  knochenOrt.forEach((p, i) => invers.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16));
  zugriffe.push(lege(invers, { componentType: 5126, count: KNOCHEN.length, type: 'MAT4' }));
  const bild = farbtafel(FARBEN);
  felder.push(bild);

  const sichten = [];
  let ort = 0;
  for (const f of felder) {
    sichten.push({ buffer: 0, byteOffset: ort, byteLength: f.byteLength });
    ort = auf4(ort + f.byteLength);
  }
  const bin = new Uint8Array(ort);
  felder.forEach((f, i) => bin.set(new Uint8Array(f.buffer, f.byteOffset, f.byteLength), sichten[i].byteOffset));

  const netzKnoten = KNOCHEN.length;
  const knoten = KNOCHEN.map((name, i) => {
    const e = ELTERN[i];
    const p = knochenOrt[i];
    const q = e < 0 ? [0, 0, 0] : knochenOrt[e];
    return { name, translation: [p[0] - q[0], p[1] - q[1], p[2] - q[2]], children: KNOCHEN.map((_, j) => j).filter((j) => ELTERN[j] === i) };
  });
  for (const k of knoten) if (!k.children.length) delete k.children;
  knoten.push({ name: 'Figur', mesh: 0, skin: 0 });
  const meta = { name: 'Prueffigur', version: '1', authors: ['jhmod-figur'] };
  const gltf = {
    asset: { version: '2.0', generator: 'jhmod-figur Prueffigur' },
    scenes: [{ nodes: [0, netzKnoten] }],
    nodes: knoten,
    skins: [{ joints: KNOCHEN.map((_, i) => i), inverseBindMatrices: zugriffe.length - 1 }],
    meshes: [{ name: 'Figur', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 }, indices: 5, material: 0, targets: ziele }], extras: { targetNames: formNamen } }],
    materials: [{ name: 'Farbtafel', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: sichten.length - 1, mimeType: 'image/png' }],
    accessors: zugriffe.map(({ nr, ...rest }) => ({ bufferView: nr, ...rest })),
    bufferViews: sichten,
    buffers: [{ byteLength: bin.length }],
  };
  // VRM 0.x nennt links und rechts wie 1.0 nach der Figur; in der gedrehten Datei liegt ihr linker Arm bei −x.
  if (fassung === '0') {
    const alt = { aa: 'a', ih: 'i', ou: 'u', ee: 'e', oh: 'o', blinkLeft: 'blink_l', blinkRight: 'blink_r' };
    gltf.extensionsUsed = ['VRM'];
    gltf.extensions = { VRM: {
      exporterVersion: 'jhmod-figur Prueffigur',
      meta: { title: meta.name, author: meta.authors[0] },
      humanoid: { humanBones: KNOCHEN.map((bone, node) => ({ bone, node })) },
      blendShapeMaster: { blendShapeGroups: [
        ...FORMEN.map((f, index) => ({ name: f, presetName: alt[f], binds: [{ mesh: 0, index, weight: 100 }] })),
        { name: 'Blink', presetName: 'blink', binds: [5, 6].map((index) => ({ mesh: 0, index, weight: 100 })) },
      ] },
    } };
  } else {
    const preset = Object.fromEntries(FORMEN.map((f, index) => [f, { morphTargetBinds: [{ node: netzKnoten, index, weight: 1 }] }]));
    preset.blink = { morphTargetBinds: [5, 6].map((index) => ({ node: netzKnoten, index, weight: 1 })) };
    gltf.extensionsUsed = ['VRMC_vrm'];
    gltf.extensions = { VRMC_vrm: { specVersion: '1.0', meta, humanoid: { humanBones: Object.fromEntries(KNOCHEN.map((name, node) => [name, { node }])) }, expressions: { preset } } };
  }
  aendern(gltf);

  const text = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLaenge = auf4(text.length);
  const aus = new Uint8Array(12 + 8 + jsonLaenge + 8 + bin.length);
  const d = new DataView(aus.buffer);
  d.setUint32(0, 0x46546c67, true);
  d.setUint32(4, 2, true);
  d.setUint32(8, aus.length, true);
  d.setUint32(12, jsonLaenge, true);
  d.setUint32(16, 0x4e4f534a, true);
  aus.fill(0x20, 20, 20 + jsonLaenge);
  aus.set(text, 20);
  d.setUint32(20 + jsonLaenge, bin.length, true);
  d.setUint32(24 + jsonLaenge, 0x004e4942, true);
  aus.set(bin, 28 + jsonLaenge);
  return aus;
}
