// Kamera der Figur ohne Grafik: waehlt die Einstellung zum Gespraech und faehrt weich dorthin. Die Einstellungen
// und Zeiten stehen in daten/kamera.json.
//
// Regeln:
// - In Ruhe steht die ganze Figur im Bild. Hoert, denkt oder spricht die Figur, faehrt die Kamera naeher.
// - Naeher geht es sofort. Zurueck erst, wenn die Ruhe eine Weile gedauert hat: zwischen zwei Saetzen pendelt nichts.
// - Die Fahrt hat keinen Ruck und schiesst nie ueber das Ziel hinaus.
// - Mit verringerter Bewegung gibt es keine Fahrt: die Einstellung wechselt in einem Bild.
// - Folgen ist abschaltbar; dann steht die Kamera in der genannten Einstellung.

/** Erzeugt die Kamera. `bild(jetzt, dt, lage)` mit `lage`: `{ haltung, sprechend, verringern }`. */
export function erzeugeKamera(kamera) {
  const gibt = (name) => typeof name === 'string' && Object.hasOwn(kamera.einstellungen, name);
  const z = {
    folgen: kamera.folgenVorgabe === true,
    fest: kamera.ruhe,
    ziel: null, // Name der Einstellung, zu der die Kamera faehrt
    weiterSeit: null, // seit wann eine weitere Einstellung gewuenscht ist
    ort: [0, 0], // mitte_y, halb
    tempo: [0, 0],
  };
  const aus = { mitteY: 0, halb: 1, abstand: 1, einstellung: kamera.ruhe, faehrt: false };
  // Kritisch gedaempft: nach fahrt_ms ist ein Hundertstel des Weges uebrig.
  const omega = 6.64 / Math.max(kamera.fahrt_ms, 1);

  /** `folgen`: dem Gespraech folgen; `einstellung`: wo die Kamera steht, wenn sie nicht folgt. Unbekanntes wird die Ruhe. */
  function setze({ folgen, einstellung }) {
    z.folgen = folgen === true;
    if (einstellung !== undefined) z.fest = gibt(einstellung) ? einstellung : kamera.ruhe;
  }

  function wunsch(lage) {
    if (!z.folgen) return z.fest;
    const name = lage.sprechend ? kamera.haltungen.sprechen : kamera.haltungen[lage.haltung];
    return gibt(name) ? name : kamera.ruhe;
  }

  function bild(jetzt, dt, lage) {
    const soll = wunsch(lage);
    if (z.ziel === null) {
      z.ziel = soll;
      const e = kamera.einstellungen[soll];
      z.ort = [e.mitte_y, e.halb];
    } else if (soll !== z.ziel) {
      const naeher = kamera.einstellungen[soll].halb < kamera.einstellungen[z.ziel].halb;
      if (!z.folgen || naeher) {
        z.ziel = soll;
        z.weiterSeit = null;
      } else {
        if (z.weiterSeit === null) z.weiterSeit = jetzt;
        if (jetzt - z.weiterSeit >= kamera.zurueck_nach_ms) {
          z.ziel = soll;
          z.weiterSeit = null;
        }
      }
    } else {
      z.weiterSeit = null;
    }
    const e = kamera.einstellungen[z.ziel];
    const ziel = [e.mitte_y, e.halb];
    let faehrt = false;
    for (let j = 0; j < 2; j++) {
      if (lage.verringern === true) {
        z.ort[j] = ziel[j];
        z.tempo[j] = 0;
        continue;
      }
      // Geschlossene Loesung der kritisch gedaempften Feder: stabil bei jedem Zeitschritt.
      const x = z.ort[j] - ziel[j];
      const c = z.tempo[j] + omega * x;
      const ab = Math.exp(-omega * dt);
      z.ort[j] = ziel[j] + (x + c * dt) * ab;
      z.tempo[j] = (c - omega * (x + c * dt)) * ab;
      if (Math.abs(z.ort[j] - ziel[j]) > 0.002) faehrt = true;
    }
    aus.mitteY = z.ort[0];
    aus.halb = z.ort[1];
    aus.abstand = z.ort[1] * kamera.abstand;
    aus.einstellung = z.ziel;
    aus.faehrt = faehrt;
    return aus;
  }

  return { setze, bild, stand: () => ({ folgen: z.folgen, einstellung: z.ziel ?? (z.folgen ? kamera.ruhe : z.fest) }) };
}
