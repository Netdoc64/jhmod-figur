// Der eine Weg von den Bytes einer Figurdatei zum Modell fuer den Zeichner: erst der Pruefer, dann der Leser.
// Was der Pruefer abweist, wird nie gelesen und nie gezeichnet.

import { pruefeVrm } from '../../pruefer/vrm.mjs';
import { leseVrm } from './lesen.mjs';

/**
 * Die Grenzen des Zeichners fuer diesen Rechner. `vrm` ist der Abschnitt aus daten/zeichner-grenzen.json; `rechner`
 * nennt, was die Umgebung ueber den Rechner weiss (`{ speicher_gb }`, im Browser `navigator.deviceMemory`). Aus
 * `vrm.rechner.stufen` gilt die hoechste Stufe, deren `ab_gb` der Rechner erreicht; ihre Felder ersetzen die
 * gleichnamigen Grundwerte. Ohne Angabe gelten die Grundwerte.
 */
export function grenzenFuerRechner(vrm, rechner = null) {
  const gb = Number.isFinite(rechner?.speicher_gb) ? rechner.speicher_gb : -1;
  const stufen = (Array.isArray(vrm?.rechner?.stufen) ? vrm.rechner.stufen : []).filter((s) => Number.isFinite(s?.ab_gb) && s.ab_gb <= gb);
  const stufe = stufen.sort((a, b) => a.ab_gb - b.ab_gb).at(-1);
  if (!stufe) return vrm;
  const { ab_gb: _, ...werte } = stufe;
  return { ...vrm, ...werte };
}

/**
 * - `bytes`: die ganze Datei als Uint8Array.
 * - `figurGrenzen`: daten/figur-grenzen.json (Grenzen des Pruefers).
 * - `zeichnerGrenzen`: daten/zeichner-grenzen.json (Abschnitt `vrm`: Grenzen des Zeichners).
 * - `gesichtswerte`: die 52 Namen.
 * - `knochenNamen`: daten/knochen-namen.json, fuer Dateien ohne VRM-Angaben.
 * - `rechner`: `{ speicher_gb }`, siehe `grenzenFuerRechner`.
 *
 * Liefert `{ ok: true, modell, befund }` oder `{ ok: false, grund, befund }`. `grund` ist ein Satz fuer den
 * Menschen. Wirft nie.
 */
export function ladeFigurdatei(bytes, { figurGrenzen, zeichnerGrenzen, gesichtswerte, knochenNamen = null, rechner = null }) {
  const befund = pruefeVrm(bytes, figurGrenzen, { gesichtswerte });
  if (!befund.ok) return { ok: false, grund: befund.befunde[0]?.text ?? 'Die Figurdatei wurde abgewiesen.', befund };
  const gelesen = leseVrm(bytes, grenzenFuerRechner(zeichnerGrenzen.vrm, rechner), { knochenNamen });
  if (!gelesen.modell) return { ok: false, grund: gelesen.fehler, befund };
  return { ok: true, modell: gelesen.modell, befund };
}
