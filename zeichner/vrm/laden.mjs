// Der eine Weg von den Bytes einer Figurdatei zum Modell fuer den Zeichner: erst der Pruefer, dann der Leser.
// Was der Pruefer abweist, wird nie gelesen und nie gezeichnet.

import { pruefeVrm } from '../../pruefer/vrm.mjs';
import { leseVrm } from './lesen.mjs';

/**
 * - `bytes`: die ganze Datei als Uint8Array.
 * - `figurGrenzen`: daten/figur-grenzen.json (Grenzen des Pruefers).
 * - `zeichnerGrenzen`: daten/zeichner-grenzen.json (Abschnitt `vrm`: Grenzen des Zeichners).
 * - `gesichtswerte`: die 52 Namen.
 *
 * Liefert `{ ok: true, modell, befund }` oder `{ ok: false, grund, befund }`. `grund` ist ein Satz fuer den
 * Menschen. Wirft nie.
 */
export function ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen, gesichtswerte }) {
  const befund = pruefeVrm(bytes, figurGrenzen, { gesichtswerte });
  if (!befund.ok) return { ok: false, grund: befund.befunde[0]?.text ?? 'Die Figurdatei wurde abgewiesen.', befund };
  const gelesen = leseVrm(bytes, zeichnerGrenzen.vrm);
  if (!gelesen.modell) return { ok: false, grund: gelesen.fehler, befund };
  return { ok: true, modell: gelesen.modell, befund };
}
