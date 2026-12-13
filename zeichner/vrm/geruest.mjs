// Das Geruest einer Figurdatei: rechnet aus der Ruhelage und wenigen Drehungen (Kopf, Augen, Arme) die Lage jedes
// Knotens und daraus die Matrizen fuer die Haut. Reine Rechnung, kein Zeichnen.
//
// Drehungen werden im Raum des Betrachters genannt (x nach rechts, y nach oben, z zum Betrachter) und hier in den
// Raum des jeweiligen Knochens umgerechnet. Damit gilt dieselbe Zahl fuer VRM 1.0 (Figur blickt nach +z) und fuer
// VRM 0.x (Figur blickt nach −z und wird als Ganzes umgedreht).

import { ausTeilen, einheit, mal, punkt, qachse, qausMatrix, qgegen, qmal } from './mathe.mjs';

const RAD = Math.PI / 180;

/**
 * - `modell`: aus `leseVrm`.
 * - `regeln`: Abschnitt `vrm` aus daten/zeichner-grenzen.json (`armeSenken_grad`, `blick_grad`, `halsAnteil`).
 */
export function erzeugeGeruest(modell, regeln) {
  const { knoten, folge, knochen } = modell;
  // VRM 0.x blickt von der Kamera weg: die ganze Figur dreht sich um die Hochachse.
  const wurzel = modell.art === 'vrm0' ? ausTeilen([0, 0, 0], qachse('y', Math.PI), [1, 1, 1]) : einheit();
  const ruhe = knoten.map(() => einheit());
  const welt = knoten.map(() => einheit());
  const eigen = knoten.map((k) => k.fest ?? ausTeilen(k.t, k.r, k.s));
  for (const i of folge) mal(knoten[i].eltern >= 0 ? ruhe[knoten[i].eltern] : wurzel, eigen[i], ruhe[i]);
  const ruheDrehung = ruhe.map((m) => qausMatrix(m));
  const dreh = new Map(); // Knoten -> Drehung im Raum des Betrachters
  const lage = new Float32Array(16);

  // Arme: aus der T-Haltung nach unten. Die Seite steht in der Ruhelage (wo der Arm im Bild haengt).
  const arme = [];
  for (const name of ['leftUpperArm', 'rightUpperArm']) {
    const nr = knochen[name];
    if (nr === undefined) continue;
    const x = ruhe[nr][12];
    // Eine VRM-Figur steht in der T-Haltung. Eine Datei ohne VRM-Angaben steht, wie ihr Urheber sie gestellt hat:
    // dort wird gemessen, wie weit der Arm schon haengt, und nur der Rest gesenkt.
    let schon = 0;
    if (modell.art === 'glb') {
      const kind = knoten[nr].kinder[0];
      if (kind === undefined) continue;
      const dx = Math.abs(ruhe[kind][12] - ruhe[nr][12]);
      const dy = ruhe[kind][13] - ruhe[nr][13];
      schon = Math.atan2(-dy, dx) / RAD;
    }
    const grad = Math.max(0, regeln.armeSenken_grad - schon);
    arme.push([nr, qachse('z', (x >= 0 ? -1 : 1) * grad * RAD)]);
  }

  function rechne(pose) {
    dreh.clear();
    for (const [nr, q] of arme) dreh.set(nr, q);
    if (pose) {
      const k = pose.kopf ?? { nick: 0, dreh: 0, neig: 0 };
      const kopf = (anteil) => qmal(qachse('z', -k.neig * RAD * anteil), qmal(qachse('y', k.dreh * RAD * anteil), qachse('x', k.nick * RAD * anteil)));
      const hals = knochen.neck !== undefined ? regeln.halsAnteil : 0;
      if (knochen.neck !== undefined) dreh.set(knochen.neck, kopf(hals));
      if (knochen.head !== undefined) dreh.set(knochen.head, kopf(1 - hals));
      const b = pose.blick ?? { x: 0, y: 0 };
      const auge = qmal(qachse('y', b.x * regeln.blick_grad * RAD), qachse('x', -b.y * regeln.blick_grad * RAD));
      for (const name of ['leftEye', 'rightEye']) if (knochen[name] !== undefined) dreh.set(knochen[name], auge);
    }
    for (const i of folge) {
      const k = knoten[i];
      const eltern = k.eltern >= 0 ? welt[k.eltern] : wurzel;
      const q = dreh.get(i);
      if (q && !k.fest) {
        // Drehung des Betrachters in den Raum des Knochens: Ruhe⁻¹ · q · Ruhe.
        const r = ruheDrehung[i];
        mal(eltern, ausTeilen(k.t, qmal(k.r, qmal(qgegen(r), qmal(q, r))), k.s, lage), welt[i]);
      } else {
        mal(eltern, eigen[i], welt[i]);
      }
    }
    return welt;
  }

  rechne(null);
  const kasten = { min: [0, 0, 0], max: [0, 0, 0] };
  // Der Kasten des Lesers steht im Raum der Datei; nach dem Umdrehen tauschen x und z die Seite.
  for (let j = 0; j < 3; j++) {
    const a = punkt(wurzel, modell.kasten.min)[j];
    const b = punkt(wurzel, modell.kasten.max)[j];
    kasten.min[j] = Math.min(a, b);
    kasten.max[j] = Math.max(a, b);
  }
  const kopfOrt = knochen.head !== undefined ? [ruhe[knochen.head][12], ruhe[knochen.head][13], ruhe[knochen.head][14]] : null;

  return {
    wurzel,
    kasten,
    kopfOrt,
    /** Lage jedes Knotens zur Pose (`{ kopf: {nick, dreh, neig} in Grad, blick: {x, y} }` oder null fuer die Ruhe). */
    rechne,
    /** Schreibt die Hautmatrizen einer Haut hintereinander nach `ziel` ab `versatz` (in Matrizen). */
    haut(haut, weltLage, ziel, versatz) {
      for (let g = 0; g < haut.gelenke.length; g++) {
        mal(weltLage[haut.gelenke[g]], haut.invers.subarray(g * 16, g * 16 + 16), ziel.subarray((versatz + g) * 16, (versatz + g) * 16 + 16));
      }
    },
  };
}

/**
 * Wo die Kamera fuer eine Figurdatei steht. Die Kamera des Zeichners rechnet in der Einheit der mitgelieferten Figur
 * (halbe Kopfhoehe = 1, Ursprung in der Kopfmitte, Boden bei `boden`). Eine fremde Figur hat andere Proportionen:
 * darum wird der Kopf auf den Kopf gelegt und der Boden auf den Boden, dazwischen gestreckt.
 * Liefert `{ mitteY, halb, abstand }` in der Einheit der Datei.
 */
export function kameraFuer(kam, geruest, boden, regeln) {
  const oben = geruest.kasten.max[1];
  const unten = geruest.kasten.min[1];
  const hoehe = oben - unten;
  const hals = geruest.kopfOrt ? Math.min(Math.max(geruest.kopfOrt[1], unten + hoehe * 0.5), oben - hoehe * 0.02) : oben - hoehe * regeln.kopfAnteil;
  const halbKopf = (oben - hals) * regeln.kopfStreckung * 0.5;
  const mitte = oben - halbKopf;
  const kinn = mitte - halbKopf;
  const leib = (kinn - unten) / Math.max(-1 - boden, 1e-6);
  const ort = (y) => (y >= -1 ? mitte + y * halbKopf : kinn + (y + 1) * leib);
  const a = ort(kam.mitteY + kam.halb);
  const b = ort(kam.mitteY - kam.halb);
  const halb = Math.max((a - b) / 2, 1e-6);
  return { mitteY: (a + b) / 2, halb, abstand: halb * (kam.abstand / kam.halb) };
}
