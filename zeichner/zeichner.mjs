// Der Zeichner: nimmt Nachrichten des Steuerformats und zeichnet die Figur auf eine Flaeche. Er waehlt selbst
// WebGPU oder das Ersatzbild in 2D, haelt die Bildrate der Stufe ein, steht bei Pause still und wechselt auf das
// Ersatzbild, wenn die Grafikeinheit verloren geht. Er laeuft im Fenster und in einem Worker (OffscreenCanvas).
//
// Er laedt nichts nach und oeffnet keine Verbindung: Figur, Stimmungen und Grenzen bekommt er als Werte.

import { erzeugePose } from './pose.mjs';
import { erzeugeFlach } from './flach.mjs';
import { erzeugeRaum } from './raum.mjs';

/**
 * Startet den Zeichner.
 * - `neueFlaeche()`: liefert eine frische Zeichenflaeche (Canvas oder OffscreenCanvas). Wird beim Start gerufen und
 *   noch einmal, wenn von WebGPU auf das Ersatzbild gewechselt wird (eine Flaeche kennt nur eine Zeichenart).
 * - `figur`, `stimmungen`, `grenzen`, `mundVorsilben`: die Datendateien dieses Repos als Werte.
 * - `melde(nachricht)`: bekommt `stand` (laedt, bereit, ersatz, fehler) und einmal je Sekunde `messung`.
 * - `nur`: `'flach'` erzwingt das Ersatzbild.
 */
export async function starteZeichner({
  neueFlaeche,
  figur,
  stimmungen,
  grenzen,
  mundVorsilben,
  melde = () => {},
  nur = null,
  uhr = () => globalThis.performance.now(),
  naechstesBild = (f) => globalThis.requestAnimationFrame(f),
  zufall = Math.random,
  gpu = globalThis.navigator?.gpu,
}) {
  const pose = erzeugePose({ stimmungen, grenzen, mundVorsilben, zufall });
  let flaeche = neueFlaeche();
  let maler = null;
  let beendet = false;
  let laeuft = false;
  let letztes = -Infinity;
  let groesse = [flaeche.width, flaeche.height];
  const mess = { ab: uhr(), bilder: 0, summe_ms: 0, max_ms: 0 };

  melde({ art: 'stand', zustand: 'laedt' });

  function ersatz(grund) {
    if (beendet) return;
    maler?.ende();
    flaeche = neueFlaeche();
    flaeche.width = groesse[0];
    flaeche.height = groesse[1];
    maler = erzeugeFlach(flaeche, figur);
    if (!maler) {
      melde({ art: 'stand', zustand: 'fehler', grund: 'keine Zeichenflaeche' });
      return;
    }
    melde({ art: 'stand', zustand: 'ersatz', grund });
    anstossen();
  }

  if (nur !== 'flach') {
    const raum = await erzeugeRaum(flaeche, figur, gpu);
    if (raum.fehler) {
      ersatz(raum.fehler);
    } else {
      maler = raum;
      melde({ art: 'stand', zustand: 'bereit' });
      raum.verloren.then((grund) => {
        if (maler === raum) ersatz(grund);
      });
    }
  } else {
    maler = erzeugeFlach(flaeche, figur);
    melde(maler ? { art: 'stand', zustand: 'ersatz', grund: 'Ersatzbild gewaehlt' } : { art: 'stand', zustand: 'fehler', grund: 'keine Zeichenflaeche' });
  }

  function schritt() {
    laeuft = false;
    if (beendet || !maler) return;
    const jetzt = uhr();
    const st = pose.stand();
    if (st.pause) return; // steht, bis pause endet
    anstossen();
    // Bildrate der Stufe: Bilder dazwischen werden ausgelassen.
    if (jetzt - letztes < 1000 / st.bildrate - 2) return;
    letztes = jetzt;
    const p = pose.bild(jetzt);
    try {
      maler.zeichne(p, st.verringern ? 0 : jetzt / 1000);
    } catch (e) {
      ersatz(`Zeichnen: ${e?.message ?? e}`);
      return;
    }
    const dauer = uhr() - jetzt;
    mess.bilder += 1;
    mess.summe_ms += dauer;
    mess.max_ms = Math.max(mess.max_ms, dauer);
    if (jetzt - mess.ab >= 1000) {
      melde({ art: 'messung', zeichner: maler.art, bilder: mess.bilder, mittel_ms: mess.summe_ms / mess.bilder, max_ms: mess.max_ms, sprechend: p.sprechend });
      mess.ab = jetzt;
      mess.bilder = 0;
      mess.summe_ms = 0;
      mess.max_ms = 0;
    }
  }

  function anstossen() {
    if (laeuft || beendet) return;
    laeuft = true;
    naechstesBild(schritt);
  }

  anstossen();

  return {
    /** Nimmt eine Nachricht des Steuerformats. Liefert `{ ok }` oder `{ ok: false, grund }`; wirft nie. */
    nachricht(m) {
      const antwort = pose.nachricht(m, uhr());
      if (antwort.ok && m.art === 'pause' && !m.an) anstossen();
      return antwort;
    },
    /** Neue Groesse der Zeichenflaeche in Bildpunkten. */
    groesse(breite, hoehe) {
      groesse = [Math.max(1, Math.round(breite)), Math.max(1, Math.round(hoehe))];
      flaeche.width = groesse[0];
      flaeche.height = groesse[1];
    },
    /** Die Flaeche, auf die gerade gezeichnet wird. */
    flaeche: () => flaeche,
    stand: () => ({ ...pose.stand(), zeichner: maler?.art ?? null }),
    ende() {
      beendet = true;
      maler?.ende();
      maler = null;
    },
  };
}
