// Ersatzbild in 2D: dieselbe Figur, flach gezeichnet. Laeuft ueberall, wo es eine 2D-Zeichenflaeche gibt, auch
// ohne Grafikeinheit. Nimmt dieselbe Gesichtsform (gesicht.mjs) und dieselben Gelenkpunkte (koerper.mjs) wie der
// Zeichner im Raum.

import { formFuer, gesichtsform, masseFuer } from './gesicht.mjs';
import { koerperform, ruhelage } from './koerper.mjs';

/** Erzeugt den 2D-Zeichner auf `flaeche` (Canvas oder OffscreenCanvas). Liefert null, wenn es keine 2D-Flaeche gibt. */
export function erzeugeFlach(flaeche, figur, koerper, grenzen = null) {
  const ctx = flaeche.getContext('2d');
  if (!ctx) return null;
  const f = figur.farben;
  // Masse und Formen der Figur: eine angepasste Figur aendert sie in den Grenzen des Zeichners.
  const MASSE = masseFuer(figur, grenzen?.figur?.masseAnteil);
  const haare = f.haare ? formFuer(figur.haare, grenzen?.figur?.haare) : null;
  const schnitt = f.kleidung ? formFuer(figur.kleidung, grenzen?.figur?.kleidung) : null;
  const kleid = f.kleidung ?? f.haut;
  const m = koerper.masse;
  const form = {};
  const leib = {};
  const ruhe = ruhelage(koerper);
  const rand = 0.02; // Dicke der Umrisslinie

  // Glied zwischen zwei Punkten [x, y, z, Radius]; `mehr` macht es fuer den Umriss dicker.
  function glied(a, b, mehr, ra = a[3], rb = b[3]) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lang = Math.hypot(dx, dy) || 1;
    const nx = -dy / lang;
    const ny = dx / lang;
    const r0 = ra + mehr;
    const r1 = rb + mehr;
    ctx.beginPath();
    ctx.moveTo(a[0] + nx * r0, a[1] + ny * r0);
    ctx.lineTo(b[0] + nx * r1, b[1] + ny * r1);
    ctx.lineTo(b[0] - nx * r1, b[1] - ny * r1);
    ctx.lineTo(a[0] - nx * r0, a[1] - ny * r0);
    ctx.closePath();
    ctx.fill();
    for (const [p, r] of [[a, r0], [b, r1]]) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Erst alles etwas dicker in der Linienfarbe, dann in der eigenen Farbe: so bekommt die Summe der Teile einen Umriss.
  function zweimal(farbe, teile) {
    ctx.fillStyle = f.linie;
    teile(rand);
    ctx.fillStyle = farbe;
    teile(0);
  }

  function arm(a) {
    zweimal(kleid, (mehr) => {
      glied(a.schulter, a.ellbogen, mehr);
      glied(a.ellbogen, a.hand, mehr, a.ellbogen[3], m.arm_r[2]);
    });
    zweimal(f.haut, (mehr) => {
      ctx.beginPath();
      ctx.arc(a.hand[0], a.hand[1], a.hand[3] + mehr, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** `detail`: `{ fein }` der Detailstufe. */
  function zeichne(pose, _zeit, detail = { fein: 1 }) {
    const breite = flaeche.width;
    const hoehe = flaeche.height;
    const kam = pose.kamera ?? { mitteY: 0, halb: 1.445 };
    const s = hoehe / (2 * kam.halb); // Pixel je Einheit
    const g = gesichtsform(pose.werte, form);
    const k = koerperform(pose.koerper ?? ruhe, pose.kopf, koerper, MASSE, leib);
    const rad = Math.PI / 180;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, breite, hoehe);
    // Ursprung in die Bildmitte, y nach oben; die Kamera schiebt die Figur.
    ctx.translate(breite / 2, hoehe / 2);
    ctx.scale(s, -s);
    ctx.translate(0, -kam.mitteY);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Schein am Boden
    ctx.save();
    ctx.translate(k.schweif[0], m.boden_y);
    ctx.scale(m.schein[0], m.schein[1] * 0.3);
    const schein = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    schein.addColorStop(0, `${f.ring}55`);
    schein.addColorStop(1, `${f.ring}00`);
    ctx.fillStyle = schein;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Ein Arm, dessen Hand hinter dem Rumpf liegt, wird zuerst gezeichnet.
    const hinten = k.arme.filter((a) => a.hand[2] < k.brust[2]);
    const vorn = k.arme.filter((a) => a.hand[2] >= k.brust[2]);
    hinten.forEach(arm);

    // Rumpf, Schweif und Schulterguertel
    zweimal(kleid, (mehr) => {
      glied(k.huefte, k.schweif, mehr);
      glied(k.brust, k.huefte, mehr);
      ctx.beginPath();
      ctx.ellipse(k.guertel[0], k.guertel[1], MASSE.schulter[0] + mehr, MASSE.schulter[1] + mehr, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // Abzeichen: Zierde, die nur aus der Naehe da ist.
    if (detail.fein > 0.01) {
      ctx.globalAlpha = Math.min(1, detail.fein);
      ctx.strokeStyle = f.ring;
      ctx.lineWidth = m.abzeichen.dick * 2;
      ctx.beginPath();
      ctx.arc(k.brust[0], k.brust[1] + m.abzeichen.hoch, m.abzeichen.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Hals
    zweimal(f.haut, (mehr) => glied(k.halsUnten, k.halsOben, mehr));
    if (schnitt) {
      // Ausschnitt in Hautfarbe (rund bis spitz), darueber der Kragen am Hals.
      const oben = k.guertel[1] + MASSE.schulter[1];
      const mitte = k.halsUnten[0];
      const weit = MASSE.halsR * 1.6;
      ctx.strokeStyle = f.linie;
      ctx.lineWidth = rand;
      if (schnitt.ausschnitt > 0) {
        ctx.fillStyle = f.haut;
        ctx.beginPath();
        ctx.moveTo(mitte - weit, oben);
        ctx.quadraticCurveTo(mitte - weit * (1 - schnitt.spitz), oben - schnitt.ausschnitt, mitte, oben - schnitt.ausschnitt);
        ctx.quadraticCurveTo(mitte + weit * (1 - schnitt.spitz), oben - schnitt.ausschnitt, mitte + weit, oben);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      if (schnitt.kragen > 0) {
        ctx.fillStyle = kleid;
        ctx.beginPath();
        ctx.rect(mitte - MASSE.halsR - rand, oben - 0.05, (MASSE.halsR + rand) * 2, schnitt.kragen + 0.05);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Kopf: dreht um den Nacken.
    ctx.save();
    ctx.translate(k.nacken[0], k.nacken[1]);
    ctx.rotate(pose.kopf.neig * rad);
    ctx.translate(0, MASSE.nacken);

    // Drehen und Nicken verschieben das Gesicht auf dem Kopf.
    const dx = Math.sin(pose.kopf.dreh * rad) * 0.55;
    const dy = -Math.sin(pose.kopf.nick * rad) * 0.5;

    // Haare hinter dem Kopf: ein Schopf, der bis `seite` herabreicht.
    if (haare) {
      const breit = MASSE.kopf[0] + 0.05 + haare.oben * 0.3;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-3, haare.seite, 6, 6);
      ctx.clip();
      ctx.fillStyle = f.haare;
      ctx.strokeStyle = f.linie;
      ctx.lineWidth = rand;
      ctx.beginPath();
      ctx.ellipse(dx * 0.15, haare.oben * 0.5, breit, MASSE.kopf[1] + 0.04 + haare.oben, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (haare.seite < 0) ctx.fillRect(-breit, haare.seite, breit * 2, -haare.seite);
      ctx.restore();
    }

    // Leuchtring
    ctx.strokeStyle = f.ring;
    ctx.lineWidth = 0.045;
    ctx.beginPath();
    ctx.ellipse(dx * 0.3, MASSE.ringY, MASSE.ringR, 0.1, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Das Kinn sinkt mit dem Kiefer.
    ctx.fillStyle = f.haut;
    ctx.strokeStyle = f.linie;
    ctx.lineWidth = rand;
    ctx.beginPath();
    ctx.ellipse(0, -g.kiefer * 0.03, MASSE.kopf[0], MASSE.kopf[1] + g.kiefer * 0.03, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Haare auf dem Kopf: alles ueber dem Haaransatz, der zur Seite hin abfaellt.
    if (haare) {
      const unten = Math.max(haare.seite, MASSE.augeY + 0.07);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, haare.oben * 0.5, MASSE.kopf[0] + rand, MASSE.kopf[1] + rand + haare.oben, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = f.haare;
      ctx.strokeStyle = f.linie;
      ctx.lineWidth = rand;
      ctx.beginPath();
      ctx.moveTo(-2, 2);
      ctx.lineTo(-MASSE.kopf[0] + dx * 0.3, unten + dy);
      ctx.quadraticCurveTo(dx * 0.3, 2 * (haare.ansatz + dy) - (unten + dy), MASSE.kopf[0] + dx * 0.3, unten + dy);
      ctx.lineTo(2, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Augen und Brauen. Index 0 ist die linke Seite der Figur, im Bild rechts.
    for (let i = 0; i < 2; i++) {
      const seite = i === 0 ? 1 : -1;
      const ex = seite * MASSE.augeX + dx;
      const ey = MASSE.augeY + dy;
      const ry = Math.max(0.006, MASSE.augeR[1] * (1 - g.lid[i]) + g.weit[i] * 0.02);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, ey, MASSE.augeR[0], ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = f.augweiss;
      ctx.fill();
      ctx.clip();
      const bx = ex + pose.blick.x * 0.05;
      const by = ey + pose.blick.y * 0.04;
      ctx.fillStyle = f.auge;
      ctx.beginPath();
      ctx.arc(bx, by, MASSE.iris, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = f.innen;
      ctx.beginPath();
      ctx.arc(bx, by, MASSE.iris * 0.45, 0, Math.PI * 2);
      ctx.fill();
      if (detail.fein > 0.01) {
        ctx.globalAlpha = Math.min(1, detail.fein);
        ctx.fillStyle = f.augweiss;
        ctx.beginPath();
        ctx.arc(bx + 0.028, by + 0.03, 0.016, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      ctx.strokeStyle = f.linie;
      ctx.lineWidth = 0.014;
      ctx.beginPath();
      ctx.ellipse(ex, ey, MASSE.augeR[0], ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.lineWidth = MASSE.braueDick * 2;
      ctx.beginPath();
      ctx.moveTo(seite * MASSE.braueInnen + dx, MASSE.braueY + dy + g.braue[i][0]);
      ctx.lineTo(seite * MASSE.braueAussen + dx, MASSE.braueY + 0.01 + dy + g.braue[i][1]);
      ctx.stroke();
    }

    // Mund: Linse zwischen zwei Boegen. Die Boegen laufen in den Mundwinkeln zusammen.
    const mx = g.mundX + dx;
    const my = g.mundY + dy;
    const bogen = (mitte) => {
      ctx.moveTo(mx - g.halb, my + g.ecke);
      // Parabel durch die Winkel mit Scheitel in `mitte`: Kontrollpunkt liegt doppelt so weit.
      ctx.quadraticCurveTo(mx, my + 2 * mitte - g.ecke, mx + g.halb, my + g.ecke);
    };
    if (g.oben - g.unten > 0.012) {
      ctx.save();
      ctx.beginPath();
      bogen(g.oben);
      ctx.quadraticCurveTo(mx, my + 2 * g.unten - g.ecke, mx - g.halb, my + g.ecke);
      ctx.fillStyle = f.innen;
      ctx.fill();
      ctx.clip();
      if (g.zaehne > 0) {
        ctx.globalAlpha = g.zaehne;
        ctx.fillStyle = f.zahn;
        ctx.fillRect(mx - g.halb, my + g.oben - 0.04, g.halb * 2, 0.06);
        ctx.globalAlpha = 1;
      }
      if (g.zunge > 0) {
        ctx.fillStyle = f.zunge;
        ctx.beginPath();
        ctx.ellipse(mx, my + g.unten, g.halb * 0.6, 0.07 * g.zunge, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.strokeStyle = f.lippe;
    ctx.lineWidth = g.dick;
    ctx.beginPath();
    bogen(g.oben);
    ctx.stroke();
    ctx.beginPath();
    bogen(g.unten);
    ctx.stroke();
    ctx.restore();

    // Arme vor dem Rumpf, auch vor dem Kopf (Hand am Kinn).
    vorn.forEach(arm);
  }

  return { art: 'flach', zeichne, bildzeit: () => null, ende() {} };
}
