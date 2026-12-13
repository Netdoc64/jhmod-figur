// Nur fuer die Testseite: macht aus einem Text ein grobes Lippenbild, damit der Zeichner ohne Stimme und ohne
// Lippenmodell etwas zu zeigen hat. Das ist kein Ersatz fuer ein Lippenmodell: es raet die Dauer je Buchstabe.

const RUND = 'uoüö';
const WEIT = 'aä';
const BREIT = 'eiy';
const ZU = 'mbp';
const ENG = 'fvwszßxcjlnrdtkgqh';

/** Bilder fuer `text` bei `bildrate`. Jedes Bild hat die Werte in der Reihenfolge von `NAMEN`. */
export const NAMEN = ['jawOpen', 'mouthClose', 'mouthPucker', 'mouthFunnel', 'mouthStretchLeft', 'mouthStretchRight'];

export function probeBilder(text, bildrate = 60, zeichen_ms = 75) {
  const ziele = [];
  for (const z of text.toLowerCase()) {
    let b = [0, 0, 0, 0, 0, 0];
    let dauer = zeichen_ms;
    if (RUND.includes(z)) b = [0.35, 0, 0.7, 0.3, 0, 0];
    else if (WEIT.includes(z)) b = [0.75, 0, 0, 0, 0.1, 0.1];
    else if (BREIT.includes(z)) b = [0.35, 0, 0, 0, 0.5, 0.5];
    else if (ZU.includes(z)) b = [0.05, 0.05, 0, 0, 0, 0];
    else if (ENG.includes(z)) b = [0.18, 0, 0, 0.1, 0.1, 0.1];
    else dauer = z === ' ' ? zeichen_ms : zeichen_ms * 3; // Satzzeichen: Pause
    ziele.push({ b, dauer });
  }
  const bilder = [];
  let jetzt = [0, 0, 0, 0, 0, 0];
  for (const { b, dauer } of ziele) {
    const n = Math.max(1, Math.round((dauer * bildrate) / 1000));
    for (let i = 0; i < n; i++) {
      jetzt = jetzt.map((x, j) => x + (b[j] - x) * 0.35);
      bilder.push(jetzt.map((x) => Math.round(x * 1000) / 1000));
    }
  }
  for (let i = 0; i < Math.round(bildrate / 5); i++) {
    jetzt = jetzt.map((x) => x * 0.6);
    bilder.push(jetzt.map((x) => Math.round(x * 1000) / 1000));
  }
  return bilder;
}
