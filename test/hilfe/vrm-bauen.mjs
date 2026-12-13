// Baut kleine Pruefdateien im Format VRM (glTF binaer) im Speicher. Keine davon liegt im Repo: jede entsteht im Test
// aus wenigen Zeilen, damit man sieht, was an ihr falsch ist.

const MAGIE = 0x46546c67;
const TEIL_JSON = 0x4e4f534a;
const TEIL_BIN = 0x004e4942;

/** Kopf eines PNG-Bildes mit den genannten Massen (ohne Bilddaten: der Pruefer liest nur den Kopf). */
export function png(breite, hoehe) {
  const b = new Uint8Array(33);
  const d = new DataView(b.buffer);
  d.setUint32(0, 0x89504e47);
  d.setUint32(4, 0x0d0a1a0a);
  d.setUint32(8, 13);
  d.setUint32(12, 0x49484452);
  d.setUint32(16, breite);
  d.setUint32(20, hoehe);
  b[24] = 8;
  b[25] = 6;
  return b;
}

/** Kopf eines JPEG-Bildes mit den genannten Massen. */
export function jpeg(breite, hoehe) {
  const b = new Uint8Array(4 + 18 + 4 + 15);
  const d = new DataView(b.buffer);
  d.setUint16(0, 0xffd8);
  d.setUint16(2, 0xffe0);
  d.setUint16(4, 16);
  d.setUint16(20, 0xffc0);
  d.setUint16(22, 17);
  b[24] = 8;
  d.setUint16(25, hoehe);
  d.setUint16(27, breite);
  return b;
}

const auf4 = (n) => (n + 3) & ~3;

/** Setzt Beschreibung und Datenteil zu einer Datei zusammen. `kopf` ueberschreibt Angaben im Kopf (fuer kaputte Dateien). */
export function glb(gltf, bin = new Uint8Array(0), { laenge, fassung = 2, magie = MAGIE, mehrTeile = [] } = {}) {
  const text = new TextEncoder().encode(typeof gltf === 'string' ? gltf : JSON.stringify(gltf));
  const jsonLaenge = auf4(text.length);
  const binLaenge = auf4(bin.length);
  const teile = [[TEIL_JSON, text, jsonLaenge, 0x20], ...(bin.length ? [[TEIL_BIN, bin, binLaenge, 0]] : []), ...mehrTeile.map(([art, b]) => [art, b, auf4(b.length), 0])];
  const gesamt = 12 + teile.reduce((s, t) => s + 8 + t[2], 0);
  const aus = new Uint8Array(gesamt);
  const d = new DataView(aus.buffer);
  d.setUint32(0, magie, true);
  d.setUint32(4, fassung, true);
  d.setUint32(8, laenge ?? gesamt, true);
  let ort = 12;
  for (const [art, b, l, fuell] of teile) {
    d.setUint32(ort, l, true);
    d.setUint32(ort + 4, art, true);
    aus.fill(fuell, ort + 8, ort + 8 + l);
    aus.set(b, ort + 8);
    ort += 8 + l;
  }
  return aus;
}

/** Rechte-Angaben einer VRM-1.0-Figur, die alles erlaubt, was sich erlauben laesst. */
export const FREI = Object.freeze({
  name: 'Probe',
  version: '1',
  authors: ['Probe-Autorin'],
  licenseUrl: ['https:', '', 'vrm.dev', 'licenses', '1.0', ''].join('/'),
  avatarPermission: 'everyone',
  allowExcessivelyViolentUsage: true,
  allowExcessivelySexualUsage: true,
  commercialUsage: 'corporation',
  allowPoliticalOrReligiousUsage: true,
  allowAntisocialOrHateUsage: true,
  creditNotation: 'unnecessary',
  allowRedistribution: true,
  modification: 'allowModificationRedistribution',
});

/**
 * Eine kleine, gueltige VRM-1.0-Figur: ein Dreieck, ein Bild, zwei Knochen, die fuenf Mundformen.
 * `aendern(gltf, bilder)` darf die Beschreibung und die Liste der Bilder veraendern, bevor die Datei entsteht.
 */
export function figur({ meta = FREI, aendern = () => {}, namen = [] } = {}) {
  const bilder = [png(64, 64)];
  const gltf = {
    asset: { version: '2.0', generator: 'Pruefdatei' },
    extensionsUsed: ['VRMC_vrm'],
    extensions: {
      VRMC_vrm: {
        specVersion: '1.0',
        meta: { ...meta },
        humanoid: { humanBones: { hips: { node: 0 }, head: { node: 1 } } },
        expressions: { preset: { aa: {}, ih: {}, ou: {}, ee: {}, oh: {}, blink: {} } },
      },
    },
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'hips', children: [1] }, { name: 'head', mesh: 0, skin: 0 }],
    skins: [{ joints: [0, 1] }],
    meshes: [{ name: 'Gesicht', primitives: [{ attributes: { POSITION: 0 }, indices: 1 }], extras: { targetNames: namen } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    images: [{ bufferView: 2, mimeType: 'image/png' }],
    textures: [{ source: 0 }],
  };
  aendern(gltf, bilder);
  // Datenteil: Punkte (36 Bytes), Verweise (6, aufgefuellt auf 8), dann die Bilder.
  const stuecke = [new Uint8Array(36), new Uint8Array(8), ...bilder];
  const sichten = [];
  let ort = 0;
  for (const s of stuecke) {
    sichten.push({ buffer: 0, byteOffset: ort, byteLength: s.length });
    ort = auf4(ort + s.length);
  }
  const bin = new Uint8Array(ort);
  sichten.forEach((s, i) => bin.set(stuecke[i], s.byteOffset));
  gltf.bufferViews = gltf.bufferViews ?? sichten;
  gltf.buffers = gltf.buffers ?? [{ byteLength: bin.length }];
  return glb(gltf, bin);
}

/** Dieselbe Figur als VRM 0.x. */
export function figur0({ meta = {}, aendern = () => {} } = {}) {
  return figur({
    aendern(gltf, bilder) {
      gltf.extensionsUsed = ['VRM'];
      gltf.extensions = {
        VRM: {
          exporterVersion: 'Pruefdatei',
          meta: { title: 'Probe', author: 'Probe-Autorin', ...meta },
          blendShapeMaster: { blendShapeGroups: ['A', 'I', 'U', 'E', 'O'].map((presetName) => ({ presetName: presetName.toLowerCase() })) },
        },
      };
      aendern(gltf, bilder);
    },
  });
}
