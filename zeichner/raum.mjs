// Zeichner im Raum mit WebGPU: der Kopf ist eine gerechnete Form (Abstandsfunktion), das Gesicht liegt als
// Zeichnung darauf. Keine Texturen, keine Modelle, kein Netz. Nimmt dieselbe Gesichtsform wie das Ersatzbild.

import { MASSE, farbe, gesichtsform } from './gesicht.mjs';

const FELDER = 64; // Zahlen im Uniform-Block, je 4 Byte

export const WGSL = /* wgsl */ `
struct U {
  aufloesung: vec2f,
  zeit: f32,
  kiefer: f32,
  kopf: vec4f,   // nick, dreh, neig im Bogenmass
  blick: vec4f,  // x, y
  mund: vec4f,   // halb, ecke, oben, unten
  mund2: vec4f,  // dick, zunge, zaehne, mundY
  lid: vec4f,    // lid links, lid rechts, weit links, weit rechts (Seiten der Figur)
  braue: vec4f,  // innen links, aussen links, innen rechts, aussen rechts
  mass: vec4f,   // mundX, frei, frei, frei
  haut: vec4f,
  linie: vec4f,
  augweiss: vec4f,
  auge: vec4f,
  lippe: vec4f,
  innen: vec4f,
  zunge: vec4f,
  ring: vec4f,
};

@group(0) @binding(0) var<uniform> u: U;

struct VAus {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) i: u32) -> VAus {
  var ecken = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var a: VAus;
  a.pos = vec4f(ecken[i], 0.0, 1.0);
  a.uv = ecken[i];
  return a;
}

const HALS = vec3f(0.0, -0.9, 0.0);
const SICHT = ${MASSE.sichtHalb};
const AUGE = vec2f(${MASSE.augeX}, ${MASSE.augeY});
const AUGE_R = vec2f(${MASSE.augeR[0]}, ${MASSE.augeR[1]});
const IRIS = ${MASSE.iris};
const BRAUE = vec4f(${MASSE.braueInnen}, ${MASSE.braueAussen}, ${MASSE.braueY}, ${MASSE.braueDick});
const KOPF_R = vec3f(${MASSE.kopf[0]}, ${MASSE.kopf[1]}, ${MASSE.kopf[2]});
const RING = vec2f(${MASSE.ringY}, ${MASSE.ringR});
const HALS_R = ${MASSE.halsR};
const SCHULTER = vec4f(${MASSE.schulter[0]}, ${MASSE.schulter[1]}, ${MASSE.schulter[2]}, ${MASSE.schulterY});

fn drehX(p: vec3f, w: f32) -> vec3f { let c = cos(w); let s = sin(w); return vec3f(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
fn drehY(p: vec3f, w: f32) -> vec3f { let c = cos(w); let s = sin(w); return vec3f(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
fn drehZ(p: vec3f, w: f32) -> vec3f { let c = cos(w); let s = sin(w); return vec3f(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }

// Richtung aus der Welt in den Raum des Kopfes.
fn richtung(v: vec3f) -> vec3f {
  return drehX(drehY(drehZ(v, -u.kopf.z), -u.kopf.y), -u.kopf.x);
}

fn ellipsoid(p: vec3f, r: vec3f) -> f32 {
  let k0 = length(p / r);
  let k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 0.0001);
}

fn glatt(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

fn ringAbstand(q: vec3f) -> f32 {
  let p = q - vec3f(0.0, RING.x, 0.0);
  return length(vec2f(length(p.xz) - RING.y, p.y)) - 0.028;
}

fn kopfAbstand(q: vec3f) -> f32 {
  var p = q;
  // Das Kinn sinkt mit dem Kiefer: unterhalb der Mundhoehe wird der Kopf laenger.
  let tief = max(0.0, -(p.y + 0.2));
  p.y = p.y + tief * u.kiefer * 0.07;
  let kopf = ellipsoid(p, KOPF_R);
  let hals = max(length(q.xz - vec2f(0.0, -0.06)) - HALS_R, abs(q.y + 1.5) - 0.75);
  let schulter = ellipsoid(q - vec3f(0.0, SCHULTER.w, -0.05), SCHULTER.xyz);
  return glatt(glatt(kopf, hals, 0.1), schulter, 0.14);
}

fn abstand(q: vec3f) -> f32 {
  return min(kopfAbstand(q), ringAbstand(q));
}

fn normale(q: vec3f) -> vec3f {
  let e = vec2f(0.002, -0.002);
  return normalize(
    e.xyy * abstand(q + e.xyy) + e.yyx * abstand(q + e.yyx) + e.yxy * abstand(q + e.yxy) + e.xxx * abstand(q + e.xxx));
}

fn strecke(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

// Farbe der Haut mit dem aufgezeichneten Gesicht an der Stelle q (Raum des Kopfes). px: Groesse eines Bildpunkts.
fn gesicht(q: vec3f, px: f32) -> vec3f {
  var farbe = u.haut.rgb;
  if (q.z <= 0.0) { return farbe; }
  let f = q.xy;

  for (var i = 0; i < 2; i++) {
    // i = 0: linke Seite der Figur, im Bild rechts.
    let seite = 1.0 - 2.0 * f32(i);
    let lid = select(u.lid.y, u.lid.x, i == 0);
    let weit = select(u.lid.w, u.lid.z, i == 0);
    let innen = select(u.braue.z, u.braue.x, i == 0);
    let aussen = select(u.braue.w, u.braue.y, i == 0);
    let m = vec2f(seite * AUGE.x, AUGE.y);
    let r = vec2f(AUGE_R.x, max(0.006, AUGE_R.y * (1.0 - lid) + weit * 0.02));
    let e = f - m;
    let d = (length(e / r) - 1.0) * r.y;
    if (d < px) {
      let b = e - vec2f(u.blick.x * 0.05, u.blick.y * 0.04);
      var a = u.augweiss.rgb;
      a = mix(a, u.auge.rgb, 1.0 - smoothstep(IRIS - px, IRIS + px, length(b)));
      a = mix(a, u.innen.rgb, 1.0 - smoothstep(IRIS * 0.45 - px, IRIS * 0.45 + px, length(b)));
      a = mix(a, u.linie.rgb, smoothstep(-0.014 - px, -0.014 + px, d));
      farbe = mix(a, farbe, smoothstep(-px, px, d));
    }
    let br = strecke(f, vec2f(seite * BRAUE.x, BRAUE.z + innen), vec2f(seite * BRAUE.y, BRAUE.z + 0.01 + aussen)) - BRAUE.w;
    farbe = mix(u.linie.rgb, farbe, smoothstep(-px, px, br));
  }

  // Mund: Linse zwischen zwei Parabeln, die in den Mundwinkeln zusammenlaufen.
  let halb = u.mund.x;
  let m = f - vec2f(u.mass.x, u.mund2.w);
  let t = clamp(m.x / halb, -1.0, 1.0);
  let oben = u.mund.z + (u.mund.y - u.mund.z) * t * t;
  let unten = u.mund.w + (u.mund.y - u.mund.w) * t * t;
  let seitlich = max(abs(m.x) - halb, 0.0);
  let hoch = max(m.y - oben, unten - m.y);
  let offen = (u.mund.z - u.mund.w) > 0.012;
  if (offen && seitlich <= 0.0 && hoch < px) {
    var a = u.innen.rgb;
    let zunge = length((m - vec2f(0.0, u.mund.w)) / vec2f(halb * 0.6, max(0.07 * u.mund2.y, 0.0001))) - 1.0;
    a = mix(u.zunge.rgb, a, smoothstep(-0.05, 0.05, zunge));
    let zahn = step(u.mund.z - 0.04, m.y) * step(m.y, u.mund.z + 0.02) * u.mund2.z;
    a = mix(a, u.augweiss.rgb, zahn);
    farbe = mix(a, farbe, smoothstep(-px, px, hoch));
  }
  let lippe = min(length(vec2f(seitlich, m.y - oben)), length(vec2f(seitlich, m.y - unten))) - u.mund2.x * 0.5;
  farbe = mix(u.lippe.rgb, farbe, smoothstep(-px, px, lippe));
  return farbe;
}

fn licht(q: vec3f, strahl: vec3f, px: f32) -> vec3f {
  let n = normale(q);
  let l = richtung(normalize(vec3f(-0.45, 0.65, 0.75)));
  let hell = max(dot(n, l), 0.0) * 0.55 + 0.45;
  let rand = pow(1.0 - max(dot(n, -strahl), 0.0), 3.0);
  if (ringAbstand(q) < kopfAbstand(q)) {
    return u.ring.rgb * (1.05 + 0.1 * sin(u.zeit * 2.0));
  }
  return gesicht(q, px) * (0.5 + 0.62 * hell) + u.ring.rgb * rand * 0.35;
}

@fragment
fn fs(a: VAus) -> @location(0) vec4f {
  let seiten = u.aufloesung.x / u.aufloesung.y;
  let px = 2.0 * SICHT / u.aufloesung.y;
  let weite = 4.2;
  let auge = vec3f(0.0, 0.0, weite);
  let ziel = vec3f(a.uv.x * seiten * SICHT, a.uv.y * SICHT, 0.0);
  let ursprung = richtung(auge - HALS) + HALS;
  let strahl = richtung(normalize(ziel - auge));

  var t = weite - 2.4;
  var naechster = 1000.0;
  var naechsterT = t;
  var treffer = false;
  for (var i = 0; i < 56; i++) {
    let d = abstand(ursprung + strahl * t);
    if (d < naechster) { naechster = d; naechsterT = t; }
    if (d < 0.0008) { treffer = true; break; }
    t = t + d * 0.9;
    if (t > weite + 2.6) { break; }
  }
  // Am Rand der Form wird nach Abdeckung gemischt, damit die Kante glatt bleibt.
  var deckung = 1.0;
  if (!treffer) {
    deckung = 1.0 - smoothstep(0.0, px * 1.5, naechster);
    t = naechsterT;
  }
  let schein = exp(-max(ringAbstand(ursprung + strahl * naechsterT), 0.0) * 14.0) * 0.3;
  if (deckung <= 0.0) {
    return vec4f(u.ring.rgb * schein, schein);
  }
  let f = licht(ursprung + strahl * t, strahl, px);
  // Farbe ist mit der Deckung vorab multipliziert.
  let rest = schein * (1.0 - deckung);
  return vec4f(f * deckung + u.ring.rgb * rest, deckung + rest);
}
`;

/**
 * Erzeugt den Zeichner im Raum auf `flaeche`. Liefert `{ fehler }`, wenn WebGPU hier nicht geht; der Aufrufer
 * nimmt dann das Ersatzbild.
 */
export async function erzeugeRaum(flaeche, figur, gpu = globalThis.navigator?.gpu) {
  if (!gpu) return { fehler: 'kein WebGPU' };
  let adapter;
  try {
    adapter = await gpu.requestAdapter({ powerPreference: 'low-power' });
  } catch {
    adapter = null;
  }
  if (!adapter) return { fehler: 'keine Grafikeinheit' };
  let geraet;
  try {
    geraet = await adapter.requestDevice();
  } catch {
    return { fehler: 'Grafikeinheit lehnt ab' };
  }
  const kontext = flaeche.getContext('webgpu');
  if (!kontext) {
    geraet.destroy();
    return { fehler: 'keine Zeichenflaeche fuer WebGPU' };
  }
  const format = gpu.getPreferredCanvasFormat();
  kontext.configure({ device: geraet, format, alphaMode: 'premultiplied' });

  const modul = geraet.createShaderModule({ code: WGSL });
  const info = await modul.getCompilationInfo();
  const fehler = info.messages.find((m) => m.type === 'error');
  if (fehler) {
    geraet.destroy();
    return { fehler: `Zeichenprogramm: ${fehler.message} (Zeile ${fehler.lineNum})` };
  }
  const ablauf = geraet.createRenderPipeline({
    layout: 'auto',
    vertex: { module: modul, entryPoint: 'vs' },
    fragment: {
      module: modul,
      entryPoint: 'fs',
      targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }],
    },
    primitive: { topology: 'triangle-list' },
  });
  const puffer = geraet.createBuffer({ size: FELDER * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bindung = geraet.createBindGroup({ layout: ablauf.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: puffer } }] });

  const zahlen = new Float32Array(FELDER);
  const namen = ['haut', 'linie', 'augweiss', 'auge', 'lippe', 'innen', 'zunge', 'ring'];
  namen.forEach((n, i) => zahlen.set([...farbe(figur.farben[n]), 1], 32 + i * 4));
  const form = {};
  const rad = Math.PI / 180;

  function zeichne(pose, zeit_s) {
    const g = gesichtsform(pose.werte, form);
    zahlen.set([flaeche.width, flaeche.height, zeit_s, g.kiefer], 0);
    zahlen.set([pose.kopf.nick * rad, pose.kopf.dreh * rad, pose.kopf.neig * rad, 0], 4);
    zahlen.set([pose.blick.x, pose.blick.y, 0, 0], 8);
    zahlen.set([g.halb, g.ecke, g.oben, g.unten], 12);
    zahlen.set([g.dick, g.zunge, g.zaehne, g.mundY], 16);
    zahlen.set([g.lid[0], g.lid[1], g.weit[0], g.weit[1]], 20);
    zahlen.set([g.braue[0][0], g.braue[0][1], g.braue[1][0], g.braue[1][1]], 24);
    zahlen.set([g.mundX, 0, 0, 0], 28);
    geraet.queue.writeBuffer(puffer, 0, zahlen);
    const befehle = geraet.createCommandEncoder();
    const gang = befehle.beginRenderPass({
      colorAttachments: [{ view: kontext.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
    });
    gang.setPipeline(ablauf);
    gang.setBindGroup(0, bindung);
    gang.draw(3);
    gang.end();
    geraet.queue.submit([befehle.finish()]);
  }

  return {
    art: 'raum',
    zeichne,
    /** Erfuellt sich, wenn die Grafikeinheit verloren geht (Schlaf, Treiber, Kartenwechsel). */
    verloren: geraet.lost.then((v) => v?.message || 'Grafikeinheit verloren'),
    ende() {
      kontext.unconfigure();
      geraet.destroy();
    },
  };
}
