// Der Zeichner: nimmt Nachrichten des Steuerformats und zeichnet die Figur auf eine Flaeche. Er waehlt selbst
// WebGPU oder das Ersatzbild in 2D, waehlt die Detailstufe nach der Groesse des Gesichts in Bildpunkten, haelt
// deren Bildrate ein, steht bei Pause still und wechselt auf das Ersatzbild, wenn die Grafikeinheit verloren geht.
// Er laeuft im Fenster und in einem Worker (OffscreenCanvas).
//
// Er laedt nichts nach und oeffnet keine Verbindung: Figur, Stimmungen und Grenzen bekommt er als Werte.

import { GESICHTSWERTE, erzeugePose } from './pose.mjs';
import { erzeugeDetail, flaecheImBudget, flaechenBytes } from './detail.mjs';
import { MASSE } from './gesicht.mjs';
import { erzeugeFlach } from './flach.mjs';
import { erzeugeRaum } from './raum.mjs';

/**
 * Startet den Zeichner.
 * - `neueFlaeche()`: liefert eine frische Zeichenflaeche (Canvas oder OffscreenCanvas). Wird beim Start gerufen und
 *   noch einmal, wenn von WebGPU auf das Ersatzbild gewechselt wird (eine Flaeche kennt nur eine Zeichenart).
 * - `figur`, `stimmungen`, `grenzen`, `koerper`, `kamera`, `detailstufen`, `mundVorsilben`: die Datendateien
 *   dieses Repos als Werte.
 * - `melde(nachricht)`: bekommt `stand` (laedt, bereit, ersatz, fehler) und einmal je Sekunde `messung`.
 * - `nur`: `'flach'` erzwingt das Ersatzbild.
 * - `datei`: `{ modell, tafel, maler }` zeichnet statt der mitgelieferten Figur eine Figurdatei: `modell` aus
 *   `vrm/laden.mjs` (also vom Pruefer angenommen), `tafel` ist daten/vrm-ausdruecke.json, `maler` ist
 *   `erzeugeVrmMaler` aus `vrm/maler.mjs`. Der Maler kommt als Wert herein, damit ein Host, der nur die
 *   mitgelieferte Figur zeichnet, den Code fuer Figurdateien gar nicht erst einbettet. Ohne WebGPU zeigt das
 *   Ersatzbild die mitgelieferte Figur; eine Figurdatei laesst sich in 2D nicht zeichnen.
 */
export async function starteZeichner({
  neueFlaeche,
  figur,
  stimmungen,
  grenzen,
  koerper,
  kamera,
  detailstufen,
  mundVorsilben,
  melde = () => {},
  nur = null,
  datei = null,
  uhr = () => globalThis.performance.now(),
  naechstesBild = (f) => globalThis.requestAnimationFrame(f),
  zufall = Math.random,
  gpu = globalThis.navigator?.gpu,
}) {
  if (!koerper || !kamera || !detailstufen) throw new TypeError('Zeichner: koerper, kamera und detailstufen fehlen');
  const pose = erzeugePose({ stimmungen, grenzen, koerper, kamera, mundVorsilben, zufall });
  const detail = erzeugeDetail(detailstufen, GESICHTSWERTE);
  const kopfhoehe = 2 * MASSE.kopf[1];
  let flaeche = neueFlaeche();
  let maler = null;
  let beendet = false;
  let laeuft = false;
  let letztes = -Infinity;
  let bildrate = detail.stand().bildrate;
  let groesse = [flaeche.width, flaeche.height];
  const mess = { ab: uhr(), bilder: 0, summe_ms: 0, max_ms: 0 };

  melde({ art: 'stand', zustand: 'laedt' });

  function ersatz(grund) {
    if (beendet) return;
    maler?.ende();
    flaeche = neueFlaeche();
    flaeche.width = groesse[0];
    flaeche.height = groesse[1];
    maler = erzeugeFlach(flaeche, figur, koerper, grenzen);
    if (!maler) {
      melde({ art: 'stand', zustand: 'fehler', grund: 'keine Zeichenflaeche' });
      return;
    }
    melde({ art: 'stand', zustand: 'ersatz', grund });
    anstossen();
  }

  if (nur !== 'flach') {
    const raum = datei
      ? await datei.maler(flaeche, datei.modell, { namen: GESICHTSWERTE, tafel: datei.tafel, regeln: grenzen.vrm, boden: koerper.masse.boden_y, gpu, uhr })
      : await erzeugeRaum(flaeche, figur, koerper, gpu, uhr, grenzen);
    if (raum.fehler) {
      ersatz(raum.fehler);
    } else {
      maler = raum;
      melde({ art: 'stand', zustand: 'bereit', ...(raum.befund ? { figur: raum.befund() } : {}) });
      raum.verloren.then((grund) => {
        if (maler === raum) ersatz(grund);
      });
    }
  } else {
    maler = erzeugeFlach(flaeche, figur, koerper, grenzen);
    melde(maler ? { art: 'stand', zustand: 'ersatz', grund: 'Ersatzbild gewaehlt' } : { art: 'stand', zustand: 'fehler', grund: 'keine Zeichenflaeche' });
  }

  function schritt() {
    laeuft = false;
    if (beendet || !maler) return;
    const jetzt = uhr();
    const st = pose.stand();
    if (st.pause) return; // steht, bis pause endet
    anstossen();
    // Bildrate der Detailstufe, hoechstens die der gewaehlten Bildqualitaet: Bilder dazwischen werden ausgelassen.
    if (jetzt - letztes < 1000 / Math.min(st.bildrate, bildrate) - 2) return;
    const dt = Math.min(Math.max(jetzt - letztes, 0), 250);
    letztes = jetzt;
    const p = pose.bild(jetzt);
    // Entscheidend ist die Hoehe des Gesichts in Bildpunkten der Flaeche, nicht der Zoom.
    const d = detail.bild(jetzt, dt, (flaeche.height * kopfhoehe) / (2 * p.kamera.halb), st.akku);
    bildrate = d.bildrate;
    for (let i = 0; i < p.werte.length; i++) p.werte[i] *= d.maske[i];
    try {
      maler.zeichne(p, st.verringern ? 0 : jetzt / 1000, d);
    } catch (e) {
      ersatz(`Zeichnen: ${e?.message ?? e}`);
      return;
    }
    const dauer = uhr() - jetzt;
    mess.bilder += 1;
    mess.summe_ms += dauer;
    mess.max_ms = Math.max(mess.max_ms, dauer);
    if (jetzt - mess.ab >= 1000) {
      const mittel_ms = mess.summe_ms / mess.bilder;
      const grafik_ms = maler.bildzeit();
      // Last an der eigenen Bildzeit: zaehlt, was laenger dauert, Rechnen hier oder die Grafikeinheit.
      detail.last(Math.max(mittel_ms, grafik_ms ?? 0), jetzt);
      melde({
        art: 'messung', zeichner: maler.art, bilder: mess.bilder, mittel_ms, max_ms: mess.max_ms, grafik_ms, sprechend: p.sprechend,
        detail: d.stufe, gesicht_px: Math.round(d.gesichtPx), abzug: d.abzug, einstellung: p.kamera.einstellung,
        flaeche: [flaeche.width, flaeche.height], flaeche_bytes: flaechenBytes(flaeche.width, flaeche.height, detailstufen.budget),
      });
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
    /** Neue Groesse der Zeichenflaeche in echten Bildpunkten; ueber dem Budget der Figur wird sie verkleinert. */
    groesse(breite, hoehe) {
      groesse = flaecheImBudget(breite, hoehe, detailstufen.budget);
      flaeche.width = groesse[0];
      flaeche.height = groesse[1];
    },
    /** Die Flaeche, auf die gerade gezeichnet wird. */
    flaeche: () => flaeche,
    stand: () => ({ ...pose.stand(), zeichner: maler?.art ?? null, detail: detail.stand() }),
    ende() {
      beendet = true;
      maler?.ende();
      maler = null;
    },
  };
}
