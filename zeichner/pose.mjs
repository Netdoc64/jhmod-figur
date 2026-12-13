// Ablauf des Zeichners ohne Grafik: nimmt Nachrichten des Steuerformats (format/STEUERUNG.md) und rechnet je Bild
// eine Pose: 52 Gesichtswerte, Kopfdrehung, Blick, die Haltung des Koerpers (koerper.mjs) und die Kamera (kamera.mjs). Keine Uhr, kein Zufall und kein DOM von aussen: Zeit und
// Zufall kommen als Argumente, damit jeder Fall im Test nachstellbar ist.
//
// Regeln:
// - Jede Nachricht eines Zugs traegt zug und generation. Ein Halt verwirft alles bis zu seiner Generation; was
//   danach noch mit einer alten Generation ankommt, wird nie gezeigt.
// - Der Mund gehoert beim Sprechen dem Lippenbild. Stimmung und Haltung wirken dann nur auf den Rest.
// - Eine unbekannte Stimmung wird neutral, eine unbekannte Geste faellt weg.
// - Ohne neue Uhr laeuft das Lippenbild nur kurz weiter und schliesst dann den Mund.
// - Eine Geste bewegt Kopf und Koerper im selben Takt.

import { erzeugeKoerper } from './koerper.mjs';
import { erzeugeKamera } from './kamera.mjs';

/** Die 52 Gesichtswerte in der Reihenfolge des Zeichners (gleich format/gesichtswerte.json; ein Test haelt beide gleich). */
export const GESICHTSWERTE = Object.freeze([
  'eyeBlinkLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeSquintLeft', 'eyeWideLeft',
  'eyeBlinkRight', 'eyeLookDownRight', 'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeSquintRight', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawRight', 'jawOpen',
  'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight',
  'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft', 'mouthFrownRight',
  'mouthDimpleLeft', 'mouthDimpleRight', 'mouthStretchLeft', 'mouthStretchRight',
  'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  'mouthPressLeft', 'mouthPressRight', 'mouthLowerDownLeft', 'mouthLowerDownRight',
  'mouthUpperUpLeft', 'mouthUpperUpRight',
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'noseSneerLeft', 'noseSneerRight',
  'tongueOut',
]);

const ANZAHL = GESICHTSWERTE.length;
const STELLE = new Map(GESICHTSWERTE.map((n, i) => [n, i]));
const NAME = /^[a-z][a-z0-9_]{0,31}$/;

/** Felder je Nachricht: Pflicht und erlaubt. Dieselbe Tabelle steht in format/figur-steuerung.schema.json (Test). */
export const NACHRICHTEN = Object.freeze({
  zug: { pflicht: ['zug', 'generation'], erlaubt: ['namen', 'bildrate'] },
  werte: { pflicht: ['zug', 'generation', 'ab_ms', 'bilder'], erlaubt: [] },
  uhr: { pflicht: ['zug', 'generation', 't_ms'], erlaubt: ['laeuft'] },
  ende: { pflicht: ['zug', 'generation'], erlaubt: [] },
  halt: { pflicht: ['generation'], erlaubt: [] },
  stimmung: { pflicht: ['name'], erlaubt: ['geste'] },
  haltung: { pflicht: ['name'], erlaubt: [] },
  pause: { pflicht: ['an'], erlaubt: [] },
  bewegung: { pflicht: ['verringern'], erlaubt: [] },
  stufe: { pflicht: ['name'], erlaubt: [] },
  kamera: { pflicht: ['folgen'], erlaubt: ['einstellung'] },
  strom: { pflicht: ['akku'], erlaubt: [] },
});

const ganz = (x, von, bis) => Number.isInteger(x) && x >= von && x <= bis;
const zahl = (x, von, bis) => typeof x === 'number' && Number.isFinite(x) && x >= von && x <= bis;
const begrenzt = (x, von, bis) => (x < von ? von : x > bis ? bis : x);

/** Prueft die Form einer Nachricht. Liefert null oder den Grund der Ablehnung als kurzen Text. */
export function pruefeNachricht(m, grenzen) {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) return 'keine Nachricht';
  const form = typeof m.art === 'string' && Object.hasOwn(NACHRICHTEN, m.art) ? NACHRICHTEN[m.art] : null;
  if (!form) return 'unbekannte art';
  for (const f of form.pflicht) if (!Object.hasOwn(m, f)) return `${m.art}: ${f} fehlt`;
  for (const f of Object.keys(m)) {
    if (f !== 'art' && !form.pflicht.includes(f) && !form.erlaubt.includes(f)) return `${m.art}: unbekanntes Feld ${f}`;
  }
  const g = grenzen.steuerung;
  if ('zug' in m && !(typeof m.zug === 'string' && m.zug.length >= 1 && m.zug.length <= g.zugIdMax)) return `${m.art}: zug ungueltig`;
  if ('generation' in m && !ganz(m.generation, 0, g.generationMax)) return `${m.art}: generation ungueltig`;
  switch (m.art) {
    case 'zug':
      if ('bildrate' in m && !ganz(m.bildrate, g.bildrateMin, g.bildrateMax)) return 'zug: bildrate ungueltig';
      if ('namen' in m) {
        if (!Array.isArray(m.namen) || m.namen.length < 1 || m.namen.length > g.namenMax) return 'zug: namen ungueltig';
        if (!m.namen.every((n) => typeof n === 'string' && n.length <= 40)) return 'zug: namen ungueltig';
        if (new Set(m.namen).size !== m.namen.length) return 'zug: namen doppelt';
      }
      return null;
    case 'werte':
      if (!zahl(m.ab_ms, 0, g.zeitMax_ms)) return 'werte: ab_ms ungueltig';
      if (!Array.isArray(m.bilder) || m.bilder.length < 1 || m.bilder.length > g.bilderJeNachrichtMax) return 'werte: bilder ungueltig';
      return null;
    case 'uhr':
      if (!zahl(m.t_ms, 0, g.zeitMax_ms)) return 'uhr: t_ms ungueltig';
      if ('laeuft' in m && typeof m.laeuft !== 'boolean') return 'uhr: laeuft ungueltig';
      return null;
    case 'stimmung':
      if (typeof m.name !== 'string' || !NAME.test(m.name)) return 'stimmung: name ungueltig';
      if ('geste' in m && (typeof m.geste !== 'string' || !NAME.test(m.geste))) return 'stimmung: geste ungueltig';
      return null;
    case 'haltung':
    case 'stufe':
      return typeof m.name === 'string' && NAME.test(m.name) ? null : `${m.art}: name ungueltig`;
    case 'pause':
      return typeof m.an === 'boolean' ? null : 'pause: an ungueltig';
    case 'bewegung':
      return typeof m.verringern === 'boolean' ? null : 'bewegung: verringern ungueltig';
    case 'kamera':
      if (typeof m.folgen !== 'boolean') return 'kamera: folgen ungueltig';
      if ('einstellung' in m && (typeof m.einstellung !== 'string' || !NAME.test(m.einstellung))) return 'kamera: einstellung ungueltig';
      return null;
    case 'strom':
      return typeof m.akku === 'boolean' ? null : 'strom: akku ungueltig';
    default:
      return null;
  }
}

function ausdruck(eintrag) {
  const werte = new Float32Array(ANZAHL);
  for (const [name, wert] of Object.entries(eintrag?.werte ?? {})) {
    const i = STELLE.get(name);
    if (i !== undefined && zahl(wert, 0, 1)) werte[i] = wert;
  }
  const k = eintrag?.kopf ?? {};
  const grad = (x) => (zahl(x, -90, 90) ? x : 0);
  return { werte, kopf: [grad(k.nick), grad(k.dreh), grad(k.neig)] };
}

function kurve(punkte, anteil) {
  for (let i = 1; i < punkte.length; i++) {
    const [t0, ...a] = punkte[i - 1];
    const [t1, ...b] = punkte[i];
    if (anteil <= t1) {
      const s = t1 > t0 ? (anteil - t0) / (t1 - t0) : 1;
      const weich = s * s * (3 - 2 * s);
      return a.map((x, j) => x + (b[j] - x) * weich);
    }
  }
  return [0, 0, 0];
}

/**
 * Erzeugt den Ablauf einer Figur.
 * `stimmungen`: daten/stimmungen.json, `grenzen`: daten/zeichner-grenzen.json, `mundVorsilben`: aus
 * format/gesichtswerte.json, `zufall`: Funktion wie Math.random. `koerper` (daten/koerper.json) und `kamera`
 * (daten/kamera.json) sind fuer die ganze Figur noetig; ohne sie rechnet der Ablauf nur den Kopf.
 */
export function erzeugePose({ stimmungen, grenzen, koerper = null, kamera = null, mundVorsilben = ['jaw', 'mouth', 'tongue'], zufall = Math.random }) {
  const leib = koerper ? erzeugeKoerper(koerper) : null;
  const sicht = kamera ? erzeugeKamera(kamera) : null;
  const kieferStelle = STELLE.get('jawOpen');
  const istMund = GESICHTSWERTE.map((n) => mundVorsilben.some((v) => n.startsWith(v)));
  const neutral = stimmungen.neutral;
  const tafel = (quelle) => new Map(Object.entries(quelle ?? {}).map(([n, e]) => [n, ausdruck(e)]));
  const stimmungTafel = tafel(stimmungen.stimmungen);
  const haltungTafel = tafel(stimmungen.haltungen);
  const leer = ausdruck(null);
  const blinkStelle = [STELLE.get('eyeBlinkLeft'), STELLE.get('eyeBlinkRight')];

  const z = {
    // Steuerung
    grenze: -1, // hoechste angehaltene Generation: alles bis hierher ist verworfen
    zug: null, // { id, generation, rate, spalten, bilder: Float32Array[], uhr: { t_ms, bei, laeuft } | null, zuende }
    stimmung: neutral,
    haltung: stimmungen.ruhehaltung,
    geste: null, // { name, punkte, dauer, ab }
    pause: false,
    verringern: false,
    stufe: grenzen.stufeVorgabe,
    akku: false,
    // Geglaettetes
    ausdruck: new Float32Array(ANZAHL),
    kopf: [0, 0, 0],
    mund: 0,
    blick: [0, 0],
    blickZiel: [0, 0],
    blickBis: 0,
    blinkAb: null,
    blinkNaechstes: null,
    zuletzt: null,
    verworfen: 0,
  };

  const pose = { werte: new Float32Array(ANZAHL), kopf: { nick: 0, dreh: 0, neig: 0 }, blick: { x: 0, y: 0 }, sprechend: false, pausiert: false, stimmung: neutral, haltung: z.haltung, stufe: z.stufe, koerper: null, kamera: null };

  function gilt(m) {
    return m.generation > z.grenze && z.zug !== null && z.zug.id === m.zug && z.zug.generation === m.generation;
  }

  /** Nimmt eine Nachricht an. `jetzt` in Millisekunden einer gleichmaessig laufenden Uhr. Wirft nie. */
  function nachricht(m, jetzt) {
    const grund = pruefeNachricht(m, grenzen);
    if (grund) return { ok: false, grund };
    switch (m.art) {
      case 'zug': {
        if (m.generation <= z.grenze || (z.zug && m.generation < z.zug.generation)) return verwirf('alte generation');
        const namen = m.namen ?? GESICHTSWERTE;
        z.zug = {
          id: m.zug,
          generation: m.generation,
          rate: m.bildrate ?? grenzen.steuerung.bildrateVorgabe,
          breite: namen.length,
          spalten: namen.map((n) => STELLE.get(n) ?? -1),
          bilder: [],
          uhr: null,
          zuende: false,
        };
        return { ok: true };
      }
      case 'werte': {
        if (!gilt(m)) return verwirf('fremder zug');
        const zug = z.zug;
        const start = Math.round((m.ab_ms * zug.rate) / 1000);
        if (start + m.bilder.length > grenzen.steuerung.bilderJeZugMax) return { ok: false, grund: 'werte: zu viele bilder' };
        for (const b of m.bilder) {
          if (!Array.isArray(b) || b.length !== zug.breite) return { ok: false, grund: 'werte: bild passt nicht zu namen' };
        }
        m.bilder.forEach((b, k) => {
          const bild = new Float32Array(ANZAHL);
          for (let j = 0; j < zug.breite; j++) {
            const i = zug.spalten[j];
            const x = b[j];
            if (i >= 0 && typeof x === 'number' && Number.isFinite(x)) bild[i] = begrenzt(x, 0, 1);
          }
          zug.bilder[start + k] = bild;
        });
        return { ok: true };
      }
      case 'uhr':
        if (!gilt(m)) return verwirf('fremder zug');
        z.zug.uhr = { t_ms: m.t_ms, bei: jetzt, laeuft: m.laeuft !== false };
        return { ok: true };
      case 'ende':
        if (!gilt(m)) return verwirf('fremder zug');
        z.zug.zuende = true;
        return { ok: true };
      case 'halt':
        if (m.generation > z.grenze) z.grenze = m.generation;
        if (z.zug && z.zug.generation <= z.grenze) {
          z.zug = null;
          z.mund = 0; // Ton und Mund stehen im selben Bild
        }
        return { ok: true };
      case 'stimmung':
        z.stimmung = stimmungTafel.has(m.name) ? m.name : neutral;
        if (m.geste !== undefined) {
          const g = stimmungen.gesten?.[m.geste];
          z.geste = g ? { name: m.geste, punkte: g.kopf, dauer: g.dauer_ms, ab: jetzt } : null;
        }
        return { ok: true };
      case 'haltung':
        z.haltung = haltungTafel.has(m.name) ? m.name : stimmungen.ruhehaltung;
        return { ok: true };
      case 'pause':
        z.pause = m.an;
        if (!m.an) z.zuletzt = null; // nach der Pause kein Zeitsprung
        return { ok: true };
      case 'bewegung':
        z.verringern = m.verringern;
        return { ok: true };
      case 'stufe':
        z.stufe = Object.hasOwn(grenzen.stufen, m.name) ? m.name : grenzen.stufeVorgabe;
        return { ok: true };
      case 'kamera':
        sicht?.setze(m);
        return { ok: true };
      case 'strom':
        z.akku = m.akku;
        return { ok: true };
      default:
        return { ok: false, grund: 'unbekannte art' };
    }
  }

  function verwirf(grund) {
    z.verworfen += 1;
    return { ok: true, verworfen: grund };
  }

  /** Lippenbild zur Abspielzeit, oder null, wenn gerade keines gilt. */
  function lippen(jetzt) {
    const zug = z.zug;
    if (!zug || !zug.uhr) return null;
    const seit = zug.uhr.laeuft ? Math.min(Math.max(jetzt - zug.uhr.bei, 0), grenzen.uhr.ausfall_ms) : 0;
    if (zug.uhr.laeuft && jetzt - zug.uhr.bei > grenzen.uhr.ausfall_ms) return null; // Uhr ausgefallen: Mund zu
    const stelle = ((zug.uhr.t_ms + seit) * zug.rate) / 1000;
    const a = zug.bilder[Math.floor(stelle)];
    if (!a) return null;
    const b = zug.bilder[Math.floor(stelle) + 1] ?? a;
    return { a, b, anteil: stelle - Math.floor(stelle) };
  }

  function naehern(dt, zeit) {
    return zeit <= 0 ? 1 : 1 - Math.exp(-dt / zeit);
  }

  /** Rechnet die Pose zum Zeitpunkt `jetzt`. Das Ergebnis gehoert dem Ablauf und wird beim naechsten Ruf ueberschrieben. */
  function bild(jetzt) {
    pose.pausiert = z.pause;
    pose.stimmung = z.stimmung;
    pose.haltung = z.haltung;
    pose.stufe = z.stufe;
    if (z.pause) return pose;
    const dt = z.zuletzt === null ? 0 : begrenzt(jetzt - z.zuletzt, 0, 250);
    z.zuletzt = jetzt;

    const st = stimmungTafel.get(z.stimmung) ?? leer;
    const ha = haltungTafel.get(z.haltung) ?? leer;
    const lip = lippen(jetzt);
    const k = naehern(dt, grenzen.uebergang_ms / 3);
    z.mund += ((lip ? 1 : 0) - z.mund) * naehern(dt, grenzen.mund.nachlauf_ms / 3);

    // Blinzeln und Blick leben ohne Steuerung.
    const bl = grenzen.blinzeln;
    if (z.blinkNaechstes === null) z.blinkNaechstes = jetzt + spanne(bl);
    if (z.blinkAb === null && jetzt >= z.blinkNaechstes) z.blinkAb = jetzt;
    let lid = 0;
    if (z.blinkAb !== null) {
      const a = (jetzt - z.blinkAb) / bl.dauer_ms;
      if (a >= 1) {
        z.blinkAb = null;
        z.blinkNaechstes = jetzt + spanne(bl);
      } else {
        lid = Math.sin(Math.PI * a);
      }
    }
    if (!z.verringern) {
      if (jetzt >= z.blickBis) {
        const w = grenzen.blick.weite;
        z.blickZiel = [(zufall() * 2 - 1) * w, (zufall() * 2 - 1) * w * 0.6];
        z.blickBis = jetzt + grenzen.blick.min_ms + zufall() * (grenzen.blick.max_ms - grenzen.blick.min_ms);
      }
    } else {
      z.blickZiel = [0, 0];
    }
    const kb = naehern(dt, grenzen.blick.folgen_ms);
    z.blick[0] += (z.blickZiel[0] - z.blick[0]) * kb;
    z.blick[1] += (z.blickZiel[1] - z.blick[1]) * kb;

    const w = pose.werte;
    for (let i = 0; i < ANZAHL; i++) {
      const ziel = Math.min(1, st.werte[i] + ha.werte[i]);
      z.ausdruck[i] += (ziel - z.ausdruck[i]) * k;
      const l = lip ? lip.a[i] + (lip.b[i] - lip.a[i]) * lip.anteil : 0;
      w[i] = istMund[i] ? l * z.mund + z.ausdruck[i] * (1 - z.mund) : Math.min(1, z.ausdruck[i] + l * z.mund);
    }
    for (const i of blinkStelle) w[i] = Math.max(w[i], lid);

    // Kopf: Stimmung und Haltung geglaettet, Geste und Wiegen obendrauf.
    let geste = [0, 0, 0];
    let lauf = null; // die laufende Geste fuer den Koerper
    if (z.geste) {
      const a = (jetzt - z.geste.ab) / z.geste.dauer;
      if (a >= 1) z.geste = null;
      else {
        // Mit verringerter Bewegung bleibt von einer Geste nur ein Rest.
        const rest = z.verringern ? koerper?.verringert?.geste ?? 1 : 1;
        geste = kurve(z.geste.punkte, Math.max(0, a)).map((x) => x * rest);
        lauf = { name: z.geste.name, anteil: Math.max(0, a) };
      }
    }
    const wiegen = z.verringern ? 0 : grenzen.wiegen.grad;
    const phase = (jetzt / grenzen.wiegen.periode_ms) * 2 * Math.PI;
    const leben = [Math.sin(phase) * wiegen * 0.6, Math.sin(phase * 0.63 + 1.3) * wiegen, Math.sin(phase * 0.41 + 0.7) * wiegen * 0.5];
    const max = grenzen.kopfMax_grad;
    const kopf = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      z.kopf[j] += (st.kopf[j] + ha.kopf[j] - z.kopf[j]) * k;
      kopf[j] = begrenzt(z.kopf[j] + geste[j] + leben[j], -max, max);
    }
    pose.kopf.nick = kopf[0];
    pose.kopf.dreh = kopf[1];
    pose.kopf.neig = kopf[2];

    // Blick: eigenes Leben plus die Blickwerte (links und rechts sind die Seiten der Figur).
    const v = (n) => w[STELLE.get(n)];
    const seite = (v('eyeLookOutLeft') + v('eyeLookInRight') - v('eyeLookInLeft') - v('eyeLookOutRight')) / 2;
    const hoch = (v('eyeLookUpLeft') + v('eyeLookUpRight') - v('eyeLookDownLeft') - v('eyeLookDownRight')) / 2;
    pose.blick.x = begrenzt(z.blick[0] + seite, -1, 1);
    pose.blick.y = begrenzt(z.blick[1] + hoch, -1, 1);
    pose.sprechend = lip !== null;
    if (leib) pose.koerper = leib.bild(jetzt, dt, { haltung: z.haltung, verringern: z.verringern, sprechen: z.mund, kiefer: w[kieferStelle], geste: lauf });
    if (sicht) pose.kamera = sicht.bild(jetzt, dt, { haltung: z.haltung, sprechend: lip !== null, verringern: z.verringern });
    return pose;
  }

  function spanne(bl) {
    const [von, bis] = z.verringern ? [bl.verringert_min_ms, bl.verringert_max_ms] : [bl.min_ms, bl.max_ms];
    return von + zufall() * (bis - von);
  }

  /** Stand fuer Anzeige und Test. */
  function stand() {
    return {
      zug: z.zug ? { id: z.zug.id, generation: z.zug.generation, bilder: z.zug.bilder.length, zuende: z.zug.zuende } : null,
      grenze: z.grenze,
      stimmung: z.stimmung,
      haltung: z.haltung,
      pause: z.pause,
      verringern: z.verringern,
      stufe: z.stufe,
      bildrate: grenzen.stufen[z.stufe].bildrate,
      akku: z.akku,
      kamera: sicht ? sicht.stand() : null,
      verworfen: z.verworfen,
    };
  }

  return { nachricht, bild, stand };
}
