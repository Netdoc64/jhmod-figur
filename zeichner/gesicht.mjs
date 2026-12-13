// Rechnet aus den 52 Gesichtswerten die Form des gezeichneten Gesichts. Beide Zeichner (WebGPU und 2D) nehmen
// dieselben Zahlen, damit das Ersatzbild denselben Mund zeigt wie die volle Figur.
//
// Einheit: halbe Kopfhoehe = 1, Ursprung in der Kopfmitte, y nach oben, x nach rechts im Bild. Die linke Seite
// der Figur liegt im Bild rechts (x > 0).

import { GESICHTSWERTE } from './pose.mjs';

const STELLE = new Map(GESICHTSWERTE.map((n, i) => [n, i]));

/** Feste Masse des Kopfes. */
export const MASSE = Object.freeze({
  kopf: [0.84, 0.94, 0.84],
  augeX: 0.32,
  augeY: 0.18,
  augeR: [0.15, 0.125],
  iris: 0.082,
  braueY: 0.4,
  braueInnen: 0.18,
  braueAussen: 0.47,
  braueDick: 0.022,
  mundY: -0.45,
  ringY: 1.24,
  ringR: 0.42,
  // Dicke des Halses und die drei Halbmesser des Schulterguertels.
  halsR: 0.26,
  schulter: [1.15, 0.42, 0.5],
  // Drehpunkt des Kopfes unter der Kopfmitte. Der Koerper darunter steht in daten/koerper.json.
  nacken: 0.9,
});

/** Farbe `#rrggbb` als drei Anteile 0 bis 1; Unlesbares wird mittelgrau. */
export function farbe(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(typeof hex === 'string' ? hex : '');
  if (!m) return [0.5, 0.5, 0.5];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Form des Gesichts aus den Gesichtswerten (Float32Array in der Reihenfolge GESICHTSWERTE).
 * Schreibt in `ziel` und gibt es zurueck, damit je Bild nichts neu angelegt wird.
 */
export function gesichtsform(w, ziel = {}) {
  const v = (name) => w[STELLE.get(name)];
  const paar = (name) => (v(`${name}Left`) + v(`${name}Right`)) / 2;
  const kiefer = v('jawOpen');
  const spalt = Math.max(0, kiefer - v('mouthClose'));
  const spitz = v('mouthPucker');
  const trichter = v('mouthFunnel');
  const laecheln = paar('mouthSmile');
  const breit = paar('mouthStretch');
  const druck = paar('mouthPress');

  ziel.kiefer = kiefer;
  ziel.spalt = spalt;
  ziel.mundY = MASSE.mundY - kiefer * 0.04;
  ziel.mundX = (v('mouthLeft') - v('mouthRight')) * 0.04;
  ziel.halb = 0.27 * Math.max(0.35, 1 - 0.5 * spitz - 0.2 * trichter + 0.25 * breit + 0.12 * laecheln - 0.08 * druck);
  ziel.ecke = laecheln * 0.07 - paar('mouthFrown') * 0.06 - spalt * 0.03;
  ziel.oben = spalt * 0.11 + paar('mouthUpperUp') * 0.05 + trichter * 0.025;
  ziel.unten = -(spalt * 0.27 + paar('mouthLowerDown') * 0.05 + trichter * 0.025);
  ziel.dick = 0.036 + 0.03 * spitz + 0.022 * trichter - 0.012 * druck;
  ziel.zunge = Math.min(1, spalt * 1.6 + v('tongueOut'));
  ziel.zaehne = spalt > 0.06 ? Math.min(1, (spalt - 0.06) * 6) : 0;

  // Augen: Lid schliesst, weit oeffnet. Index 0 = linke Seite der Figur (im Bild rechts).
  ziel.lid = ziel.lid ?? [0, 0];
  ziel.weit = ziel.weit ?? [0, 0];
  ziel.braue = ziel.braue ?? [[0, 0], [0, 0]];
  ['Left', 'Right'].forEach((seite, i) => {
    ziel.lid[i] = Math.min(1, v(`eyeBlink${seite}`) + v(`eyeSquint${seite}`) * 0.35 + v(`cheekSquint${seite}`) * 0.15);
    ziel.weit[i] = v(`eyeWide${seite}`);
    const innen = v('browInnerUp') * 0.07 - v(`browDown${seite}`) * 0.06;
    const aussen = v(`browOuterUp${seite}`) * 0.06 - v(`browDown${seite}`) * 0.025;
    ziel.braue[i][0] = innen;
    ziel.braue[i][1] = aussen;
  });
  return ziel;
}
