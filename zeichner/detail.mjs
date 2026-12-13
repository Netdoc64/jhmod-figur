// Detailstufen der Figur ohne Grafik: waehlt die Stufe nach der Hoehe des Gesichts in echten Bildpunkten, mit
// Abstand an der Schwelle, und geht bei Last oder auf Akku herunter. Schwellen und Stufen stehen in
// daten/detailstufen.json.
//
// Regeln:
// - Entscheidend sind Bildpunkte des Gesichts, nicht der Zoom.
// - An einer Schwelle flackert nichts: hinauf erst deutlich darueber, herunter erst deutlich darunter, und nie
//   zweimal kurz hintereinander.
// - Was eine Stufe nicht zeigt, blendet aus, statt zu springen.
// - Bei Last und auf Akku geht es herunter, nie unter die groebste Stufe.

const begrenzt = (x, von, bis) => (x < von ? von : x > bis ? bis : x);

/**
 * Erzeugt die Wahl der Detailstufe. `namen`: die Gesichtswerte in der Reihenfolge des Zeichners.
 * `bild(jetzt, dt, gesichtPx, akku)` liefert `{ stufe, bildrate, schritte, fein, maske }`; das Ergebnis gehoert der
 * Wahl und wird beim naechsten Ruf ueberschrieben.
 */
export function erzeugeDetail(daten, namen) {
  const folge = daten.reihenfolge;
  const stufe = (i) => daten.stufen[folge[i]];
  const masken = folge.map((name) => {
    const vorsilben = daten.stufen[name].werte;
    return Float32Array.from(namen, (n) => (vorsilben.some((v) => v === '*' || n.startsWith(v)) ? 1 : 0));
  });
  const z = { nachPx: null, seit: -Infinity, abzug: 0, ueberSeit: null, unterSeit: null, gezeigt: null };
  const aus = { stufe: folge[0], bildrate: stufe(0).bildrate, schritte: stufe(0).schritte, fein: 0, maske: new Float32Array(namen.length), gesichtPx: 0, abzug: 0 };

  function nachPixeln(px, jetzt) {
    if (z.nachPx === null) {
      let i = 0;
      while (i + 1 < folge.length && px >= stufe(i + 1).ab_px) i += 1;
      z.nachPx = i;
      z.seit = jetzt;
      return;
    }
    if (jetzt - z.seit < daten.mindestdauer_ms) return;
    let i = z.nachPx;
    while (i + 1 < folge.length && px >= stufe(i + 1).ab_px * (1 + daten.abstand)) i += 1;
    while (i > 0 && px < stufe(i).ab_px * (1 - daten.abstand)) i -= 1;
    if (i !== z.nachPx) {
      z.nachPx = i;
      z.seit = jetzt;
    }
  }

  function gilt(akku) {
    const abzug = z.abzug + (akku === true ? daten.akku.abzug : 0);
    return begrenzt((z.nachPx ?? 0) - abzug, 0, folge.length - 1);
  }

  function bild(jetzt, dt, gesichtPx, akku = false) {
    nachPixeln(gesichtPx, jetzt);
    const i = gilt(akku);
    const s = stufe(i);
    const k = z.gezeigt === null || daten.ueberblenden_ms <= 0 ? 1 : 1 - Math.exp(-dt / (daten.ueberblenden_ms / 3));
    z.gezeigt = i;
    for (let j = 0; j < aus.maske.length; j++) aus.maske[j] += (masken[i][j] - aus.maske[j]) * k;
    aus.fein += (s.fein - aus.fein) * k;
    aus.stufe = folge[i];
    aus.bildrate = s.bildrate;
    aus.schritte = s.schritte;
    aus.gesichtPx = gesichtPx;
    aus.abzug = (z.nachPx ?? 0) - i;
    return aus;
  }

  /**
   * Meldet die gemessene Zeit je Bild (Mittel der letzten Sekunde). Liegt sie lange ueber dem Anteil der Zeit eines
   * Bildes, geht es eine Stufe herunter; liegt sie lange weit darunter, wieder hinauf.
   */
  function last(bildzeit_ms, jetzt) {
    const l = daten.last;
    const soll = 1000 / aus.bildrate;
    if (bildzeit_ms > soll * l.hoch_anteil) {
      z.unterSeit = null;
      if (z.ueberSeit === null) z.ueberSeit = jetzt;
      if (jetzt - z.ueberSeit >= l.runter_nach_ms && z.abzug < l.abzugMax && gilt(false) > 0) {
        z.abzug += 1;
        z.ueberSeit = null;
      }
    } else if (bildzeit_ms < soll * l.tief_anteil) {
      z.ueberSeit = null;
      if (z.unterSeit === null) z.unterSeit = jetzt;
      if (jetzt - z.unterSeit >= l.rauf_nach_ms && z.abzug > 0) {
        z.abzug -= 1;
        z.unterSeit = null;
      }
    } else {
      z.ueberSeit = null;
      z.unterSeit = null;
    }
    return z.abzug;
  }

  return { bild, last, stand: () => ({ stufe: aus.stufe, bildrate: aus.bildrate, abzug: z.abzug, gesichtPx: aus.gesichtPx }) };
}

/**
 * Groesse der Zeichenflaeche im Budget der Figur: passt sie nicht, wird sie gleichmaessig verkleinert.
 * Liefert `[breite, hoehe]` in ganzen Bildpunkten.
 */
export function flaecheImBudget(breite, hoehe, budget) {
  const b = Math.max(1, Math.round(breite));
  const h = Math.max(1, Math.round(hoehe));
  const frei = (budget.flaeche_MiB * 1024 * 1024) / (budget.puffer * budget.bytesJeBildpunkt);
  if (b * h <= frei) return [b, h];
  const k = Math.sqrt(frei / (b * h));
  return [Math.max(1, Math.floor(b * k)), Math.max(1, Math.floor(h * k))];
}

/** Speicher der Zeichenflaeche in Bytes, so wie ihn das Budget zaehlt. */
export const flaechenBytes = (breite, hoehe, budget) => breite * hoehe * budget.puffer * budget.bytesJeBildpunkt;
