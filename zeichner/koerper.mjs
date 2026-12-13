// Koerper der Figur ohne Grafik: rechnet je Bild die Haltung des Koerpers (Rumpf, Haende, Atem) und daraus die
// Gelenkpunkte im Raum. Beide Zeichner (WebGPU und 2D) nehmen dieselben Punkte. Masse, Bewegungen, Haltungen und
// der Anteil des Koerpers an den Gesten stehen in daten/koerper.json.
//
// Einheit: halbe Kopfhoehe = 1, Ursprung in der Kopfmitte der ruhenden Figur, x im Bild nach rechts, y nach oben,
// z zum Betrachter. Index 0 ist die linke Seite der Figur (im Bild rechts, x > 0).

const RAD = Math.PI / 180;
const begrenzt = (x, von, bis) => (x < von ? von : x > bis ? bis : x);
const naehern = (dt, zeit) => (zeit <= 0 ? 1 : 1 - Math.exp(-dt / zeit));

/**
 * Drehung aus nick (vor), dreh (zur Seite) und neig (zur Schulter) in Grad als neun Zahlen, Zeile fuer Zeile.
 * Dieselbe Reihenfolge wie im Zeichenprogramm: erst nick, dann dreh, dann neig.
 */
export function drehung(nick, dreh, neig, ziel = new Float32Array(9)) {
  const sx = Math.sin(nick * RAD), cx = Math.cos(nick * RAD);
  const sy = Math.sin(dreh * RAD), cy = Math.cos(dreh * RAD);
  const sz = Math.sin(neig * RAD), cz = Math.cos(neig * RAD);
  ziel[0] = cz * cy; ziel[1] = cz * sy * sx - sz * cx; ziel[2] = cz * sy * cx + sz * sx;
  ziel[3] = sz * cy; ziel[4] = sz * sy * sx + cz * cx; ziel[5] = sz * sy * cx - cz * sx;
  ziel[6] = -sy; ziel[7] = cy * sx; ziel[8] = cy * cx;
  return ziel;
}

function mal(m, x, y, z, ziel, ab = 0) {
  ziel[ab] = m[0] * x + m[1] * y + m[2] * z;
  ziel[ab + 1] = m[3] * x + m[4] * y + m[5] * z;
  ziel[ab + 2] = m[6] * x + m[7] * y + m[8] * z;
  return ziel;
}

/** Wert einer Spur aus Stuetzstellen [Anteil, a, b, c] beim Anteil 0 bis 1; ausserhalb und ohne Spur: Ruhelage. */
export function spur(punkte, anteil, ziel = [0, 0, 0]) {
  ziel[0] = 0; ziel[1] = 0; ziel[2] = 0;
  if (!Array.isArray(punkte) || !(anteil > 0) || anteil >= 1) return ziel;
  for (let i = 1; i < punkte.length; i++) {
    const a = punkte[i - 1];
    const b = punkte[i];
    if (anteil <= b[0]) {
      const s = b[0] > a[0] ? (anteil - a[0]) / (b[0] - a[0]) : 1;
      const weich = s * s * (3 - 2 * s);
      for (let j = 0; j < 3; j++) ziel[j] = a[j + 1] + (b[j + 1] - a[j + 1]) * weich;
      return ziel;
    }
  }
  return ziel;
}

/**
 * Ablauf des Koerpers. `bild(jetzt, dt, lage)` liefert die Haltung zum Zeitpunkt `jetzt` (Millisekunden); `dt` ist
 * die Zeit seit dem vorigen Bild. `lage`: `{ haltung, verringern, sprechen (0 bis 1), kiefer (0 bis 1),
 * geste: { name, anteil } | null }`. Kein Zufall, keine Uhr von aussen: jeder Fall ist im Test nachstellbar.
 */
export function erzeugeKoerper(koerper) {
  const b = koerper.bewegungen;
  const seiten = ['links', 'rechts'];
  const haltung = (name) => (Object.hasOwn(koerper.haltungen, name) ? koerper.haltungen[name] : koerper.haltungen[koerper.ruhehaltung]);
  const z = { rumpf: [0, 0, 0], haende: [[0, 0, 0], [0, 0, 0]], energie: 0, steht: false };
  const aus = { rumpf: { vor: 0, seit: 0, dreh: 0 }, versatz: [0, 0], atem: 0, schweif: 0, haende: [[0, 0, 0], [0, 0, 0]] };
  const g = [0, 0, 0];

  function bild(jetzt, dt, lage) {
    const h = haltung(lage.haltung);
    const ruhig = lage.verringern === true;
    const anteil = (name) => (ruhig ? koerper.verringert[name] ?? 0 : 1);
    const k = z.steht ? naehern(dt, koerper.uebergang_ms / 3) : 1;
    z.steht = true;
    const ziel = [h.rumpf.vor, h.rumpf.seit, h.rumpf.dreh];
    for (let j = 0; j < 3; j++) z.rumpf[j] += (ziel[j] - z.rumpf[j]) * k;
    seiten.forEach((s, i) => {
      for (let j = 0; j < 3; j++) z.haende[i][j] += (h[s][j] - z.haende[i][j]) * k;
    });

    const welle = (periode, phase = 0) => Math.sin((jetzt / periode) * 2 * Math.PI + phase);
    const gewicht = welle(b.gewicht.periode_ms) * anteil('gewicht');
    const spurAnteil = lage.geste ? anteil('geste') : 0;
    const gs = lage.geste && Object.hasOwn(koerper.gesten, lage.geste.name) ? koerper.gesten[lage.geste.name] : null;

    spur(gs?.rumpf, lage.geste?.anteil, g);
    const max = koerper.rumpfMax_grad;
    aus.rumpf.vor = begrenzt(z.rumpf[0] + g[0] * spurAnteil, -max, max);
    aus.rumpf.seit = begrenzt(z.rumpf[1] + g[1] * spurAnteil + gewicht * b.gewicht.seit_grad, -max, max);
    aus.rumpf.dreh = begrenzt(z.rumpf[2] + g[2] * spurAnteil, -max, max);
    aus.versatz[0] = gewicht * b.gewicht.versatz;
    aus.versatz[1] = welle(b.schweben.periode_ms, 0.9) * b.schweben.hub * anteil('schweben');
    aus.schweif = welle(b.gewicht.periode_ms, -0.7) * b.gewicht.schweif * anteil('gewicht');
    aus.atem = welle(b.atmen.periode_ms) * anteil('atmen');

    // Haende im Takt der Rede: so stark, wie gerade gesprochen wird und wie weit der Kiefer aufgeht.
    z.energie += (begrenzt(lage.kiefer ?? 0, 0, 1) - z.energie) * naehern(dt, b.takt.glatt_ms);
    const rede = begrenzt(lage.sprechen ?? 0, 0, 1) * (b.takt.grund + b.takt.kiefer * z.energie) * anteil('takt');
    seiten.forEach((s, i) => {
      spur(gs?.[s], lage.geste?.anteil, g);
      const phase = i * b.takt.versatz * 2 * Math.PI;
      const ruhe = b.haende.weite * anteil('haende');
      const hand = aus.haende[i];
      hand[0] = z.haende[i][0] + g[0] * spurAnteil + rede * b.takt.aussen * welle(b.takt.periode_ms * 2, phase) + ruhe * welle(b.haende.periode_ms, 1.1 + i * 2.3);
      hand[1] = z.haende[i][1] + g[1] * spurAnteil + rede * b.takt.hoch * welle(b.takt.periode_ms, phase) + ruhe * welle(b.haende.periode_ms * 0.71, i * 1.7);
      hand[2] = z.haende[i][2] + g[2] * spurAnteil + rede * b.takt.vor * welle(b.takt.periode_ms * 1.5, phase + 0.8);
      for (let j = 0; j < 3; j++) hand[j] = begrenzt(hand[j], -koerper.handMax, koerper.handMax);
    });
    return aus;
  }

  return { bild };
}

/** Ruhende Haltung fuer Zeichner, die noch kein Bild des Ablaufs haben. */
export function ruhelage(koerper) {
  const h = koerper.haltungen[koerper.ruhehaltung];
  return { rumpf: { ...h.rumpf }, versatz: [0, 0], atem: 0, schweif: 0, haende: [[...h.links], [...h.rechts]] };
}

/**
 * Gelenkpunkte im Raum aus der Haltung des Koerpers und der Kopfdrehung (`kopf`: nick, dreh, neig in Grad).
 * `masse`: die Masse des Zeichners (gesicht.mjs) mit `nacken`, `halsR` und `schulter`.
 * Schreibt in `ziel` und gibt es zurueck, damit je Bild nichts neu angelegt wird. Punkte sind [x, y, z, Radius].
 * - `nacken`: Drehpunkt des Kopfes; `kopf`: neun Zahlen der Kopfdrehung (Zeilen); `kopfmitte`
 * - `halsUnten`, `halsOben`, `brust`, `huefte`, `schweif`, `guertel` (Mitte des Schulterguertels)
 * - `arme[i]`: `schulter`, `ellbogen`, `hand` je Seite
 * - `kasten`: [x0, y0, z0, x1, y1, z1], in dem die ganze Figur liegt
 */
export function koerperform(haltung, kopf, koerper, masse, ziel = {}) {
  const m = koerper.masse;
  const nackenTief = masse.nacken;
  if (!ziel.kopf) {
    Object.assign(ziel, {
      kopf: new Float32Array(9), rumpf: new Float32Array(9), nacken: [0, 0, 0, 0], kopfmitte: [0, 0, 0, 0],
      halsUnten: [0, 0, 0, 0], halsOben: [0, 0, 0, 0], brust: [0, 0, 0, 0], huefte: [0, 0, 0, 0], schweif: [0, 0, 0, 0],
      guertel: [0, 0, 0, 0], kasten: [0, 0, 0, 0, 0, 0],
      arme: [0, 1].map(() => ({ schulter: [0, 0, 0, 0], ellbogen: [0, 0, 0, 0], hand: [0, 0, 0, 0] })),
    });
  }
  const R = drehung(haltung.rumpf.vor, haltung.rumpf.dreh, haltung.rumpf.seit, ziel.rumpf);
  const h0 = m.huefte.ort;
  const hx = h0[0] + haltung.versatz[0];
  const hy = h0[1] + haltung.versatz[1];
  const hz = h0[2];
  // Punkt des ruhenden Koerpers an seine Stelle: Drehung um die Huefte, dann der Versatz.
  const setze = (p, punkt, r, hoch = 0) => {
    mal(R, punkt[0] - h0[0], punkt[1] + hoch - h0[1], punkt[2] - h0[2], p);
    p[0] += hx; p[1] += hy; p[2] += hz; p[3] = r;
    return p;
  };
  const atem = haltung.atem;
  ziel.huefte[0] = hx; ziel.huefte[1] = hy; ziel.huefte[2] = hz; ziel.huefte[3] = m.huefte.r;
  setze(ziel.brust, m.brust.ort, m.brust.r * (1 + atem * koerper.bewegungen.atmen.brust));
  setze(ziel.guertel, m.guertel.ort, 0, atem * koerper.bewegungen.atmen.schulter);
  setze(ziel.halsUnten, m.hals.unten, masse.halsR);
  setze(ziel.nacken, [0, -nackenTief, 0], 0);
  ziel.schweif[0] = m.schweif.ort[0] + haltung.versatz[0] - haltung.schweif;
  ziel.schweif[1] = m.schweif.ort[1] + haltung.versatz[1];
  ziel.schweif[2] = m.schweif.ort[2];
  ziel.schweif[3] = m.schweif.r;

  // Der Kopf dreht um den Nacken. Er uebernimmt die Neigung des Rumpfes nicht: er bleibt dem Betrachter zugewandt.
  const K = drehung(kopf.nick, kopf.dreh, kopf.neig, ziel.kopf);
  mal(K, 0, nackenTief, 0, ziel.kopfmitte);
  mal(K, m.hals.oben[0], m.hals.oben[1], m.hals.oben[2], ziel.halsOben);
  for (let j = 0; j < 3; j++) {
    ziel.kopfmitte[j] += ziel.nacken[j];
    ziel.halsOben[j] += ziel.nacken[j];
  }
  ziel.halsOben[3] = masse.halsR;

  const kasten = ziel.kasten;
  const kopfweit = nackenTief + 0.75; // Kopf mit Leuchtring, in jeder Drehung
  for (let j = 0; j < 3; j++) {
    kasten[j] = ziel.kopfmitte[j] - kopfweit;
    kasten[j + 3] = ziel.kopfmitte[j] + kopfweit;
  }
  const dazu = (p, r) => {
    for (let j = 0; j < 3; j++) {
      kasten[j] = Math.min(kasten[j], p[j] - r);
      kasten[j + 3] = Math.max(kasten[j + 3], p[j] + r);
    }
  };
  dazu(ziel.brust, ziel.brust[3] + 0.1);
  dazu(ziel.huefte, ziel.huefte[3] + 0.1);
  dazu(ziel.schweif, ziel.schweif[3] + 0.1);
  dazu(ziel.guertel, Math.max(...masse.schulter) + 0.1);

  const pol = [0, 0, 0];
  const zielpunkt = [0, 0, 0];
  for (let i = 0; i < 2; i++) {
    const seite = i === 0 ? 1 : -1;
    const arm = ziel.arme[i];
    const hand = haltung.haende[i];
    setze(arm.schulter, [seite * m.schulter[0], m.schulter[1], m.schulter[2]], m.arm_r[0], atem * koerper.bewegungen.atmen.schulter);
    mal(R, seite * hand[0], hand[1], hand[2], zielpunkt);
    mal(R, seite * m.ellbogen[0], m.ellbogen[1], m.ellbogen[2], pol);
    zweiGlieder(arm, zielpunkt, pol, m.oberarm, m.unterarm);
    arm.ellbogen[3] = m.arm_r[1];
    arm.hand[3] = m.hand_r;
    dazu(arm.schulter, m.arm_r[0] + 0.1);
    dazu(arm.ellbogen, m.arm_r[1] + 0.1);
    dazu(arm.hand, m.hand_r + 0.1);
  }
  return ziel;
}

/** Arm aus zwei Gliedern: die Hand geht zum Ziel (von der Schulter aus), der Ellbogen weicht in Richtung `pol` aus. */
function zweiGlieder(arm, ziel, pol, a, b) {
  const s = arm.schulter;
  let lang = Math.hypot(ziel[0], ziel[1], ziel[2]);
  let dx = 0, dy = -1, dz = 0;
  if (lang > 1e-6) { dx = ziel[0] / lang; dy = ziel[1] / lang; dz = ziel[2] / lang; }
  lang = begrenzt(lang, Math.abs(a - b) + 0.05, (a + b) * 0.999);
  const entlang = (a * a - b * b + lang * lang) / (2 * lang);
  const quer = Math.sqrt(Math.max(0, a * a - entlang * entlang));
  // Anteil des Pols quer zum Arm; liegt der Pol in der Armrichtung, weicht der Ellbogen nach hinten aus.
  let p = pol[0] * dx + pol[1] * dy + pol[2] * dz;
  let qx = pol[0] - dx * p, qy = pol[1] - dy * p, qz = pol[2] - dz * p;
  let q = Math.hypot(qx, qy, qz);
  if (q < 1e-4) {
    p = -dz;
    qx = -dx * p; qy = -dy * p; qz = -1 - dz * p;
    q = Math.hypot(qx, qy, qz) || 1;
  }
  arm.ellbogen[0] = s[0] + dx * entlang + (qx / q) * quer;
  arm.ellbogen[1] = s[1] + dy * entlang + (qy / q) * quer;
  arm.ellbogen[2] = s[2] + dz * entlang + (qz / q) * quer;
  arm.hand[0] = s[0] + dx * lang;
  arm.hand[1] = s[1] + dy * lang;
  arm.hand[2] = s[2] + dz * lang;
}
