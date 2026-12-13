// Zeichnet eine Figurdatei (Modell aus lesen.mjs) mit WebGPU: Netze mit Haut, Formen fuer die Mimik, Farbe und Bild
// je Stoff, ein weiches Licht. Dieselbe Schnittstelle wie der Maler der mitgelieferten Figur (raum.mjs): `zeichne`,
// `bildzeit`, `verloren`, `ende`.
//
// Die Datei ist Daten. Ihre Bilder werden hier zu Bildpunkten entpackt und neu auf die Grafikeinheit gelegt; nichts
// aus der Datei wird ausgefuehrt, und es wird nichts geladen.

import { bildmasse } from '../../pruefer/vrm.mjs';
import { erzeugeAbbildung, leereGewichte } from './ausdruck.mjs';
import { erzeugeGeruest, kameraFuer } from './geruest.mjs';
import { sicht } from './mathe.mjs';

export const WGSL = /* wgsl */ `
struct Sicht { projektion: mat4x4f, licht: vec4f };
struct Teil { farbe: vec4f, werte: vec4f }; // werte: Versatz der Matrizen, Schwelle, 1 = durchscheinend, 1 = Maske
@group(0) @binding(0) var<uniform> sichtfeld: Sicht;
@group(0) @binding(1) var<storage, read> lagen: array<mat4x4f>;
@group(1) @binding(0) var<uniform> teil: Teil;
@group(1) @binding(1) var bild: texture_2d<f32>;
@group(1) @binding(2) var probe: sampler;

struct Ein {
  @location(0) ort: vec3f,
  @location(1) normale: vec3f,
  @location(2) uv: vec2f,
  @location(3) gelenk: vec4u,
  @location(4) gewicht: vec4f,
};
struct Aus {
  @builtin(position) ort: vec4f,
  @location(0) normale: vec3f,
  @location(1) uv: vec2f,
};

@vertex fn vs(e: Ein) -> Aus {
  let v = u32(teil.werte.x);
  let m = lagen[v + e.gelenk.x] * e.gewicht.x + lagen[v + e.gelenk.y] * e.gewicht.y
        + lagen[v + e.gelenk.z] * e.gewicht.z + lagen[v + e.gelenk.w] * e.gewicht.w;
  var a: Aus;
  a.ort = sichtfeld.projektion * (m * vec4f(e.ort, 1.0));
  a.normale = (m * vec4f(e.normale, 0.0)).xyz;
  a.uv = e.uv;
  return a;
}

@fragment fn fs(a: Aus, @builtin(front_facing) vorn: bool) -> @location(0) vec4f {
  let f = teil.farbe * textureSample(bild, probe, a.uv);
  if (teil.werte.w > 0.5 && f.a < teil.werte.y) { discard; }
  var n = a.normale;
  let l = length(n);
  if (l > 0.00001) { n = n / l; } else { n = vec3f(0.0, 0.0, 1.0); }
  if (!vorn) { n = -n; }
  let hell = 0.66 + 0.34 * smoothstep(-0.15, 0.3, dot(n, sichtfeld.licht.xyz));
  let deckung = select(1.0, f.a, teil.werte.z > 0.5);
  return vec4f(f.rgb * hell * deckung, deckung);
}
`;

const GAMMA = 1 / 2.2;

/**
 * - `flaeche`: Canvas oder OffscreenCanvas.
 * - `modell`: aus `leseVrm`.
 * - `o.namen`: die 52 Gesichtswerte in der Reihenfolge des Zeichners; `o.tafel`: daten/vrm-ausdruecke.json;
 *   `o.regeln`: Abschnitt `vrm` aus daten/zeichner-grenzen.json; `o.boden`: Boden der mitgelieferten Figur
 *   (daten/koerper.json, `masse.boden_y`), fuer die Kamera.
 *
 * Liefert den Maler oder `{ fehler }`.
 */
export async function erzeugeVrmMaler(flaeche, modell, { namen, tafel, regeln, boden, gpu = globalThis.navigator?.gpu, uhr = () => globalThis.performance.now(), bildAus = globalThis.createImageBitmap } = {}) {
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
  const scheitern = (grund) => {
    kontext.unconfigure();
    geraet.destroy();
    return { fehler: grund };
  };

  const modul = geraet.createShaderModule({ code: WGSL });
  const info = await modul.getCompilationInfo();
  const fehler = info.messages.find((m) => m.type === 'error');
  if (fehler) return scheitern(`Zeichenprogramm: ${fehler.message} (Zeile ${fehler.lineNum})`);

  const geruest = erzeugeGeruest(modell, regeln);
  const abbildung = erzeugeAbbildung(modell, namen, tafel);
  const gewichte = leereGewichte(modell);

  // ── Matrizen: je Haut ein Block, je Netzknoten ohne Haut eine einzelne ──────────────────────────────────────
  const stuecke = []; // was gezeichnet wird: ein Teil eines Netzes an einem Knoten
  const hautVersatz = modell.haeute.map(() => -1);
  let matrizen = 0;
  modell.knoten.forEach((k, nr) => {
    if (k.netz < 0) return;
    let eigen = -1;
    for (const teil of modell.netze[k.netz].teile) {
      const mitHaut = k.haut >= 0 && !!teil.gelenke;
      if (mitHaut && hautVersatz[k.haut] < 0) {
        hautVersatz[k.haut] = matrizen;
        matrizen += modell.haeute[k.haut].gelenke.length;
      }
      if (!mitHaut && eigen < 0) {
        eigen = matrizen;
        matrizen += 1;
      }
      stuecke.push({ knoten: nr, netz: k.netz, teil, versatz: mitHaut ? hautVersatz[k.haut] : eigen, mitHaut });
    }
  });
  if (!stuecke.length) return scheitern('Die Figur hat kein Netz, das sich zeichnen lässt.');
  const lagen = new Float32Array(Math.max(matrizen, 1) * 16);
  const lagenPuffer = geraet.createBuffer({ size: lagen.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const sichtZahlen = new Float32Array(20);
  const sichtPuffer = geraet.createBuffer({ size: sichtZahlen.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const plan0 = geraet.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
  ] });
  const plan1 = geraet.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
  ] });
  const aufbau = geraet.createPipelineLayout({ bindGroupLayouts: [plan0, plan1] });
  const bindung0 = geraet.createBindGroup({ layout: plan0, entries: [{ binding: 0, resource: { buffer: sichtPuffer } }, { binding: 1, resource: { buffer: lagenPuffer } }] });
  const felder = [
    { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
    { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
    { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] },
    { arrayStride: 8, attributes: [{ shaderLocation: 3, offset: 0, format: 'uint16x4' }] },
    { arrayStride: 16, attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }] },
  ];
  const ablaufTafel = new Map();
  const ablauf = (durchscheinend, beidseitig) => {
    const name = `${durchscheinend}/${beidseitig}`;
    if (!ablaufTafel.has(name)) {
      ablaufTafel.set(name, geraet.createRenderPipeline({
        layout: aufbau,
        vertex: { module: modul, entryPoint: 'vs', buffers: felder },
        fragment: { module: modul, entryPoint: 'fs', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { topology: 'triangle-list', cullMode: beidseitig ? 'none' : 'back', frontFace: 'ccw' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: !durchscheinend, depthCompare: 'less' },
      }));
    }
    return ablaufTafel.get(name);
  };

  // ── Bilder: entpacken, wenn noetig verkleinern, auf die Grafikeinheit legen ─────────────────────────────────
  const probe = geraet.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
  const weiss = geraet.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  geraet.queue.writeTexture({ texture: weiss }, new Uint8Array([255, 255, 255, 255]), {}, [1, 1]);
  const texturen = [weiss];
  let bilderFehlen = 0;
  const bilder = await Promise.all(modell.bilder.map(async (b) => {
    try {
      const m = bildmasse(b.bytes);
      if (!m || !bildAus) throw new Error('kein Bild');
      const zu = Math.min(1, regeln.texturKante_px / Math.max(m.breite, m.hoehe));
      const breite = Math.max(1, Math.round(m.breite * zu));
      const hoehe = Math.max(1, Math.round(m.hoehe * zu));
      const bitmap = await bildAus(new Blob([b.bytes], { type: m.art }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(zu < 1 ? { resizeWidth: breite, resizeHeight: hoehe, resizeQuality: 'medium' } : {}) });
      const t = geraet.createTexture({ size: [bitmap.width, bitmap.height], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
      geraet.queue.copyExternalImageToTexture({ source: bitmap }, { texture: t }, [bitmap.width, bitmap.height]);
      bitmap.close?.();
      texturen.push(t);
      return t;
    } catch {
      bilderFehlen += 1;
      return weiss;
    }
  }));

  // ── Puffer je Stueck ─────────────────────────────────────────────────────────────────────────────────────────
  const puffer = [];
  const lege = (daten, nutzung) => {
    const p = geraet.createBuffer({ size: Math.max((daten.byteLength + 3) & ~3, 4), usage: nutzung | GPUBufferUsage.COPY_DST });
    geraet.queue.writeBuffer(p, 0, daten.buffer, daten.byteOffset, daten.byteLength);
    puffer.push(p);
    return p;
  };
  for (const s of stuecke) {
    const t = s.teil;
    const n = t.punkte.length / 3;
    const stoff = modell.stoffe[t.stoff] ?? { farbe: [1, 1, 1, 1], bild: -1, art: 'OPAQUE', schwelle: 0.5, beidseitig: false };
    s.durchscheinend = stoff.art === 'BLEND';
    s.ablauf = ablauf(s.durchscheinend, stoff.beidseitig);
    s.ort = lege(t.punkte, GPUBufferUsage.VERTEX);
    s.normale = lege(t.normalen ?? Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 2 ? 1 : 0)), GPUBufferUsage.VERTEX);
    s.uv = lege(t.uv ?? new Float32Array(n * 2), GPUBufferUsage.VERTEX);
    // Ohne Haut haengt jeder Punkt ganz an der einen Matrix seines Knotens.
    s.gelenk = lege(s.mitHaut ? t.gelenke : new Uint16Array(n * 4), GPUBufferUsage.VERTEX);
    s.gewicht = lege(s.mitHaut ? t.gewichte : Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), GPUBufferUsage.VERTEX);
    const lang = t.verweise.length;
    s.verweise = lege(t.verweise, GPUBufferUsage.INDEX);
    s.anzahl = lang;
    const f = stoff.farbe;
    const zahlen = new Float32Array([f[0] ** GAMMA, f[1] ** GAMMA, f[2] ** GAMMA, f[3], s.versatz, stoff.schwelle, s.durchscheinend ? 1 : 0, stoff.art === 'MASK' ? 1 : 0]);
    const einheitlich = lege(zahlen, GPUBufferUsage.UNIFORM);
    s.bindung = geraet.createBindGroup({ layout: plan1, entries: [
      { binding: 0, resource: { buffer: einheitlich } },
      { binding: 1, resource: (stoff.bild >= 0 ? bilder[stoff.bild] : weiss).createView() },
      { binding: 2, resource: probe },
    ] });
    // Formen: nur Stuecke, die welche haben, halten ihre Punkte zum Aendern bereit.
    s.bewegt = t.formen.some((form) => form.stellen.length) ? { arbeit: new Float32Array(t.punkte), stand: new Float32Array(t.formen.length), frisch: true } : null;
  }
  const reihenfolge = [...stuecke.filter((s) => !s.durchscheinend), ...stuecke.filter((s) => s.durchscheinend)];

  let tiefe = null;
  let tiefeMass = [0, 0];
  let bildzeit = null;
  let misst = false;
  const licht = [0.35, 0.55, 0.76];

  function forme(s, soll) {
    const b = s.bewegt;
    let anders = false;
    for (let i = 0; i < b.stand.length; i++) if (Math.abs(b.stand[i] - (soll[i] ?? 0)) > regeln.formSchwelle) anders = true;
    if (!anders) return;
    b.arbeit.set(s.teil.punkte);
    for (let i = 0; i < b.stand.length; i++) {
      const w = soll[i] ?? 0;
      b.stand[i] = w;
      if (!(w > 0)) continue;
      const { stellen, delta } = s.teil.formen[i];
      for (let k = 0; k < stellen.length; k++) {
        const p = stellen[k] * 3;
        b.arbeit[p] += delta[k * 3] * w;
        b.arbeit[p + 1] += delta[k * 3 + 1] * w;
        b.arbeit[p + 2] += delta[k * 3 + 2] * w;
      }
    }
    geraet.queue.writeBuffer(s.ort, 0, b.arbeit);
  }

  function zeichne(pose) {
    const breite = flaeche.width;
    const hoehe = flaeche.height;
    if (!tiefe || tiefeMass[0] !== breite || tiefeMass[1] !== hoehe) {
      tiefe?.destroy();
      tiefe = geraet.createTexture({ size: [breite, hoehe], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
      tiefeMass = [breite, hoehe];
    }
    const welt = geruest.rechne(pose);
    modell.haeute.forEach((h, i) => { if (hautVersatz[i] >= 0) geruest.haut(h, welt, lagen, hautVersatz[i]); });
    // Ein Stueck ohne Haut haengt an der einen Matrix seines Knotens.
    for (const s of stuecke) if (!s.mitHaut) lagen.set(welt[s.knoten], s.versatz * 16);
    geraet.queue.writeBuffer(lagenPuffer, 0, lagen);

    abbildung.gewichte(pose.werte, gewichte);
    for (const s of stuecke) if (s.bewegt) forme(s, gewichte[s.netz]);

    const tief = Math.max(geruest.kasten.max[2] - geruest.kasten.min[2], geruest.kasten.max[0] - geruest.kasten.min[0], 1e-3);
    const kam = kameraFuer(pose.kamera ?? { mitteY: 0, halb: 1.445, abstand: 4.2 }, geruest, boden, regeln);
    sicht(kam.mitteY, kam.halb, kam.abstand, breite / Math.max(hoehe, 1), Math.max(kam.abstand - tief * 2, kam.abstand * 0.02), kam.abstand + tief * 2, sichtZahlen);
    sichtZahlen.set(licht, 16);
    geraet.queue.writeBuffer(sichtPuffer, 0, sichtZahlen);

    const befehle = geraet.createCommandEncoder();
    const gang = befehle.beginRenderPass({
      colorAttachments: [{ view: kontext.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: tiefe.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    gang.setBindGroup(0, bindung0);
    for (const s of reihenfolge) {
      gang.setPipeline(s.ablauf);
      gang.setBindGroup(1, s.bindung);
      gang.setVertexBuffer(0, s.ort);
      gang.setVertexBuffer(1, s.normale);
      gang.setVertexBuffer(2, s.uv);
      gang.setVertexBuffer(3, s.gelenk);
      gang.setVertexBuffer(4, s.gewicht);
      gang.setIndexBuffer(s.verweise, 'uint32');
      gang.drawIndexed(s.anzahl);
    }
    gang.end();
    geraet.queue.submit([befehle.finish()]);
    if (!misst) {
      misst = true;
      const ab = uhr();
      geraet.queue.onSubmittedWorkDone().then(() => { bildzeit = uhr() - ab; misst = false; }, () => { misst = false; });
    }
  }

  return {
    art: 'vrm',
    zeichne,
    bildzeit: () => bildzeit,
    /** Was die Figur an Mimik kann (`voll`, `grob`, `keine`) und wie viele ihrer Bilder sich nicht entpacken liessen. */
    befund: () => ({ mimik: abbildung.mimik, direkt: abbildung.direkt.length, ersatz: abbildung.ersatz, bilderFehlen }),
    verloren: geraet.lost.then((v) => v?.message || 'Grafikeinheit verloren'),
    ende() {
      tiefe?.destroy();
      for (const p of puffer) p.destroy();
      for (const t of texturen) t.destroy();
      kontext.unconfigure();
      geraet.destroy();
    },
  };
}
