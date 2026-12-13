// Zeichner im Raum mit WebGPU: die Figur ist eine gerechnete Form (Abstandsfunktion) aus Kopf, Hals, Rumpf, Armen
// und Haenden; das Gesicht liegt als Zeichnung auf dem Kopf. Keine Texturen, keine Modelle, kein Netz. Nimmt
// dieselbe Gesichtsform (gesicht.mjs) und dieselben Gelenkpunkte (koerper.mjs) wie das Ersatzbild.

import { MASSE, farbe, gesichtsform } from './gesicht.mjs';
import { koerperform, ruhelage } from './koerper.mjs';

const FELDER = 148; // Zahlen im Uniform-Block, je 4 Byte

export const WGSL = /* wgsl */ `
struct U {
  bild: vec4f,      // Breite, Hoehe, Zeit, Kiefer
  kamera: vec4f,    // Bildmitte y, halbe Bildhoehe, Abstand des Auges, Boden y
  kopfA: vec4f,     // Drehung aus dem Raum in den Kopf, drei Zeilen
  kopfB: vec4f,
  kopfC: vec4f,
  nacken: vec4f,    // Drehpunkt des Kopfes; w: Zierde 0 bis 1
  blick: vec4f,     // x, y
  mund: vec4f,      // halb, ecke, oben, unten
  mund2: vec4f,     // dick, zunge, zaehne, mundY
  lid: vec4f,       // lid links, lid rechts, weit links, weit rechts (Seiten der Figur)
  braue: vec4f,     // innen links, aussen links, innen rechts, aussen rechts
  mass: vec4f,      // mundX, Tastschritte, Tiefe des Rumpfes, Hoehe des Abzeichens
  halsU: vec4f,     // Punkte des Koerpers: xyz und Radius
  halsO: vec4f,
  brust: vec4f,
  huefte: vec4f,
  schweif: vec4f,
  guertel: vec4f,   // Mitte des Schulterguertels
  guertelR: vec4f,  // seine drei Halbmesser
  armL0: vec4f,     // linke Seite der Figur: Schulter, Ellbogen, Hand
  armL1: vec4f,
  armL2: vec4f,
  armR0: vec4f,
  armR1: vec4f,
  armR2: vec4f,
  kasten0: vec4f,   // Kasten um die Figur; w: Radius am Handgelenk
  kasten1: vec4f,
  zier: vec4f,      // Abzeichen: Radius, Dicke; Schein am Boden: Breite, Tiefe
  haut: vec4f,
  linie: vec4f,
  augweiss: vec4f,
  auge: vec4f,
  lippe: vec4f,
  innen: vec4f,
  zunge: vec4f,
  ring: vec4f,
  kleid: vec4f,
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

const NACKEN = ${MASSE.nacken};
const AUGE = vec2f(${MASSE.augeX}, ${MASSE.augeY});
const AUGE_R = vec2f(${MASSE.augeR[0]}, ${MASSE.augeR[1]});
const IRIS = ${MASSE.iris};
const BRAUE = vec4f(${MASSE.braueInnen}, ${MASSE.braueAussen}, ${MASSE.braueY}, ${MASSE.braueDick});
const KOPF_R = vec3f(${MASSE.kopf[0]}, ${MASSE.kopf[1]}, ${MASSE.kopf[2]});
const RING = vec2f(${MASSE.ringY}, ${MASSE.ringR});

// Punkt aus dem Raum in den Raum des Kopfes (Ursprung in der Kopfmitte).
fn kopfraum(p: vec3f) -> vec3f {
  let d = p - u.nacken.xyz;
  return vec3f(dot(u.kopfA.xyz, d), dot(u.kopfB.xyz, d) - NACKEN, dot(u.kopfC.xyz, d));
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

// Glied zwischen zwei Punkten, dessen Dicke von ra nach rb laeuft.
fn glied(p: vec3f, a: vec3f, b: vec3f, ra: f32, rb: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

fn kopfAbstand(q: vec3f) -> f32 {
  var p = q;
  // Das Kinn sinkt mit dem Kiefer: unterhalb der Mundhoehe wird der Kopf laenger.
  let tief = max(0.0, -(p.y + 0.2));
  p.y = p.y + tief * u.bild.w * 0.07;
  return ellipsoid(p, KOPF_R);
}

// Alles, was Haut zeigt: Kopf, Hals, Haende. p im Raum, q im Raum des Kopfes.
fn hautAbstand(p: vec3f, q: vec3f) -> f32 {
  let hals = glied(p, u.halsU.xyz, u.halsO.xyz, u.halsU.w, u.halsO.w);
  let haende = min(length(p - u.armL2.xyz) - u.armL2.w, length(p - u.armR2.xyz) - u.armR2.w);
  return glatt(glatt(kopfAbstand(q), hals, 0.1), haende, 0.05);
}

// Der Rumpf ist flacher als breit: die Tiefe wird um die Brust gestaucht.
fn tiefe(p: vec3f) -> vec3f {
  return vec3f(p.x, p.y, u.brust.z + (p.z - u.brust.z) / u.mass.z);
}

// Alles im Kleid: Rumpf, Schweif, Schulterguertel, Arme.
fn kleidAbstand(p: vec3f) -> f32 {
  let f = tiefe(p);
  let h = tiefe(u.huefte.xyz);
  let rumpf = glatt(glied(f, tiefe(u.brust.xyz), h, u.brust.w, u.huefte.w), glied(f, h, tiefe(u.schweif.xyz), u.huefte.w, u.schweif.w), 0.2) * u.mass.z;
  let guertel = ellipsoid(p - u.guertel.xyz, u.guertelR.xyz);
  let hand = u.kasten0.w;
  let links = min(glied(p, u.armL0.xyz, u.armL1.xyz, u.armL0.w, u.armL1.w), glied(p, u.armL1.xyz, u.armL2.xyz, u.armL1.w, hand));
  let rechts = min(glied(p, u.armR0.xyz, u.armR1.xyz, u.armR0.w, u.armR1.w), glied(p, u.armR1.xyz, u.armR2.xyz, u.armR1.w, hand));
  return glatt(glatt(rumpf, guertel, 0.14), min(links, rechts), 0.12);
}

fn abstand(p: vec3f) -> f32 {
  let q = kopfraum(p);
  return min(glatt(hautAbstand(p, q), kleidAbstand(p), 0.08), ringAbstand(q));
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
      // Glanzpunkt: Zierde, die nur aus der Naehe da ist.
      a = mix(a, u.augweiss.rgb, (1.0 - smoothstep(0.016 - px, 0.016 + px, length(b - vec2f(0.028, 0.03)))) * u.nacken.w);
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

fn licht(p: vec3f, strahl: vec3f, px: f32) -> vec3f {
  let q = kopfraum(p);
  let haut = hautAbstand(p, q);
  let kleid = kleidAbstand(p);
  if (ringAbstand(q) < min(haut, kleid)) {
    return u.ring.rgb * (1.05 + 0.1 * sin(u.bild.z * 2.0));
  }
  let n = normale(p);
  let l = normalize(vec3f(-0.45, 0.65, 0.75));
  let hell = max(dot(n, l), 0.0) * 0.55 + 0.45;
  let rand = pow(1.0 - max(dot(n, -strahl), 0.0), 3.0);
  var f = u.haut.rgb;
  if (kopfAbstand(q) < 0.02) { f = gesicht(q, px); }
  // Abzeichen auf der Brust: Zierde, die nur aus der Naehe da ist.
  let e = p.xy - u.brust.xy - vec2f(0.0, u.mass.w);
  let zeichen = abs(length(e) - u.zier.x) - u.zier.y;
  let k = mix(u.kleid.rgb, u.ring.rgb, (1.0 - smoothstep(-px, px, zeichen)) * step(u.brust.z, p.z) * u.nacken.w);
  f = mix(k, f, smoothstep(-0.02, 0.02, kleid - haut));
  return f * (0.5 + 0.62 * hell) + u.ring.rgb * rand * 0.35;
}

@fragment
fn fs(a: VAus) -> @location(0) vec4f {
  let seiten = u.bild.x / u.bild.y;
  let halb = u.kamera.y;
  let px = 2.0 * halb / u.bild.y;
  let auge = vec3f(0.0, u.kamera.x, u.kamera.z);
  let ziel = vec3f(a.uv.x * seiten * halb, u.kamera.x + a.uv.y * halb, 0.0);
  let strahl = normalize(ziel - auge);

  // Schein am Boden unter der Figur.
  var boden = 0.0;
  if (strahl.y < -0.0001) {
    let h = auge + strahl * ((u.kamera.w - auge.y) / strahl.y);
    let r = (h.xz - u.schweif.xz) / u.zier.zw;
    boden = exp(-dot(r, r) * 2.2) * 0.32;
  }

  // Nur im Kasten um die Figur wird getastet.
  let s = select(strahl, vec3f(0.000001), abs(strahl) < vec3f(0.000001));
  let t1 = (u.kasten0.xyz - auge) / s;
  let t2 = (u.kasten1.xyz - auge) / s;
  let nah = min(t1, t2);
  let fern = max(t1, t2);
  let ab = max(max(nah.x, nah.y), max(nah.z, 0.0));
  let bis = min(min(fern.x, fern.y), fern.z);
  if (ab > bis) {
    return vec4f(u.ring.rgb * boden, boden);
  }

  var t = ab;
  var naechster = 1000.0;
  var naechsterT = t;
  var treffer = false;
  for (var i = 0; i < 64; i++) {
    if (f32(i) >= u.mass.y) { break; }
    let d = abstand(auge + strahl * t);
    if (d < naechster) { naechster = d; naechsterT = t; }
    if (d < 0.0008) { treffer = true; break; }
    t = t + d * 0.85;
    if (t > bis) { break; }
  }
  // Am Rand der Form wird nach Abdeckung gemischt, damit die Kante glatt bleibt.
  var deckung = 1.0;
  if (!treffer) {
    deckung = 1.0 - smoothstep(0.0, px * 1.5, naechster);
    t = naechsterT;
  }
  let schein = max(exp(-max(ringAbstand(kopfraum(auge + strahl * naechsterT)), 0.0) * 14.0) * 0.3, boden);
  if (deckung <= 0.0) {
    return vec4f(u.ring.rgb * schein, schein);
  }
  let f = licht(auge + strahl * t, strahl, px);
  // Farbe ist mit der Deckung vorab multipliziert.
  let rest = schein * (1.0 - deckung);
  return vec4f(f * deckung + u.ring.rgb * rest, deckung + rest);
}
`;

/**
 * Erzeugt den Zeichner im Raum auf `flaeche`. Liefert `{ fehler }`, wenn WebGPU hier nicht geht; der Aufrufer
 * nimmt dann das Ersatzbild. `koerper`: daten/koerper.json, `uhr`: Zeit in Millisekunden fuer die Messung.
 */
export async function erzeugeRaum(flaeche, figur, koerper, gpu = globalThis.navigator?.gpu, uhr = () => globalThis.performance.now()) {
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
  namen.forEach((n, i) => zahlen.set([...farbe(figur.farben[n]), 1], 112 + i * 4));
  // Ohne eigene Farbe traegt die Figur ihr Kleid in der Farbe der Haut.
  zahlen.set([...farbe(figur.farben.kleidung ?? figur.farben.haut), 1], 144);
  const m = koerper.masse;
  const form = {};
  const leib = {};
  const ruhe = ruhelage(koerper);
  let bildzeit = null;
  let misst = false;

  /** `detail`: `{ schritte, fein }` der Detailstufe. */
  function zeichne(pose, zeit_s, detail = { schritte: 56, fein: 1 }) {
    const g = gesichtsform(pose.werte, form);
    const k = koerperform(pose.koerper ?? ruhe, pose.kopf, koerper, MASSE, leib);
    const kam = pose.kamera ?? { mitteY: 0, halb: 1.445, abstand: 4.2 };
    zahlen.set([flaeche.width, flaeche.height, zeit_s, g.kiefer], 0);
    zahlen.set([kam.mitteY, kam.halb, kam.abstand, m.boden_y], 4);
    zahlen.set([k.kopf[0], k.kopf[3], k.kopf[6], 0, k.kopf[1], k.kopf[4], k.kopf[7], 0, k.kopf[2], k.kopf[5], k.kopf[8], 0], 8);
    zahlen.set([k.nacken[0], k.nacken[1], k.nacken[2], detail.fein], 20);
    zahlen.set([pose.blick.x, pose.blick.y, 0, 0], 24);
    zahlen.set([g.halb, g.ecke, g.oben, g.unten], 28);
    zahlen.set([g.dick, g.zunge, g.zaehne, g.mundY], 32);
    zahlen.set([g.lid[0], g.lid[1], g.weit[0], g.weit[1]], 36);
    zahlen.set([g.braue[0][0], g.braue[0][1], g.braue[1][0], g.braue[1][1]], 40);
    zahlen.set([g.mundX, detail.schritte, m.flach, m.abzeichen.hoch], 44);
    zahlen.set(k.halsUnten, 48);
    zahlen.set(k.halsOben, 52);
    zahlen.set(k.brust, 56);
    zahlen.set(k.huefte, 60);
    zahlen.set(k.schweif, 64);
    zahlen.set(k.guertel, 68);
    zahlen.set([MASSE.schulter[0], MASSE.schulter[1], MASSE.schulter[2], 0], 72);
    k.arme.forEach((arm, i) => {
      zahlen.set(arm.schulter, 76 + i * 12);
      zahlen.set(arm.ellbogen, 80 + i * 12);
      zahlen.set(arm.hand, 84 + i * 12);
    });
    zahlen.set([k.kasten[0], k.kasten[1], k.kasten[2], m.arm_r[2], k.kasten[3], k.kasten[4], k.kasten[5], 0], 100);
    zahlen.set([m.abzeichen.r, m.abzeichen.dick, m.schein[0], m.schein[1]], 108);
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
    // Last an der eigenen Bildzeit: wie lange die Grafikeinheit fuer dieses Bild gebraucht hat.
    if (!misst) {
      misst = true;
      const ab = uhr();
      geraet.queue.onSubmittedWorkDone().then(() => { bildzeit = uhr() - ab; misst = false; }, () => { misst = false; });
    }
  }

  return {
    art: 'raum',
    zeichne,
    /** Zeit der Grafikeinheit fuer das zuletzt gemessene Bild in Millisekunden, oder null. */
    bildzeit: () => bildzeit,
    /** Erfuellt sich, wenn die Grafikeinheit verloren geht (Schlaf, Treiber, Kartenwechsel). */
    verloren: geraet.lost.then((v) => v?.message || 'Grafikeinheit verloren'),
    ende() {
      kontext.unconfigure();
      geraet.destroy();
    },
  };
}
