// Ersatzbild in 2D: dieselbe Figur, flach gezeichnet. Laeuft ueberall, wo es eine 2D-Zeichenflaeche gibt, auch
// ohne Grafikeinheit. Nimmt dieselbe Gesichtsform wie der Zeichner im Raum (gesicht.mjs).

import { MASSE, gesichtsform } from './gesicht.mjs';

/** Erzeugt den 2D-Zeichner auf `flaeche` (Canvas oder OffscreenCanvas). Liefert null, wenn es keine 2D-Flaeche gibt. */
export function erzeugeFlach(flaeche, figur) {
  const ctx = flaeche.getContext('2d');
  if (!ctx) return null;
  const f = figur.farben;
  const form = {};

  function zeichne(pose) {
    const breite = flaeche.width;
    const hoehe = flaeche.height;
    const s = hoehe / (2 * MASSE.sichtHalb); // Pixel je Einheit
    const g = gesichtsform(pose.werte, form);
    const rad = Math.PI / 180;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, breite, hoehe);
    // Ursprung in die Bildmitte, y nach oben, Kopf neigt um den Hals.
    ctx.translate(breite / 2, hoehe / 2);
    ctx.scale(s, -s);
    ctx.translate(0, -0.9);
    ctx.rotate(-pose.kopf.neig * rad);
    ctx.translate(0, 0.9);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Drehen und Nicken verschieben das Gesicht auf dem Kopf.
    const dx = Math.sin(pose.kopf.dreh * rad) * 0.55;
    const dy = -Math.sin(pose.kopf.nick * rad) * 0.5;

    // Hals
    ctx.fillStyle = f.haut;
    ctx.strokeStyle = f.linie;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.rect(-MASSE.halsR, -2.2, MASSE.halsR * 2, 1.5);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, MASSE.schulterY, MASSE.schulter[0], MASSE.schulter[1], 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Leuchtring
    ctx.strokeStyle = f.ring;
    ctx.lineWidth = 0.045;
    ctx.beginPath();
    ctx.ellipse(dx * 0.3, MASSE.ringY, MASSE.ringR, 0.1, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Kopf: das Kinn sinkt mit dem Kiefer.
    ctx.fillStyle = f.haut;
    ctx.strokeStyle = f.linie;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.ellipse(0, -g.kiefer * 0.03, MASSE.kopf[0], MASSE.kopf[1] + g.kiefer * 0.03, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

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
      ctx.fillStyle = f.auge;
      ctx.beginPath();
      ctx.arc(ex + pose.blick.x * 0.05, ey + pose.blick.y * 0.04, MASSE.iris, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = f.innen;
      ctx.beginPath();
      ctx.arc(ex + pose.blick.x * 0.05, ey + pose.blick.y * 0.04, MASSE.iris * 0.45, 0, Math.PI * 2);
      ctx.fill();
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
  }

  return { art: 'flach', zeichne, ende() {} };
}
